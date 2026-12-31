// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package engine

import (
	"context"
	"io"
	"io/fs"
	"path/filepath"
	"strconv"
	"sync"
	"sync/atomic"

	g "github.com/anacrolix/generics"
	"github.com/anacrolix/torrent/metainfo"
	"github.com/anacrolix/torrent/storage"

	"github.com/rivulet-kodi/rivulet-engine/internal/logging"
)

// filesFolder holds the files of a torrent, in the folder that the cache has for it.
const filesFolder = "files"

// newFileStorage keeps the files of every torrent under <dir>/<infohash>/files
// and the list of its complete pieces beside them (see pieceLists). The files
// have their final names from the start: only the list tells which of their
// pieces are there, and a file never has to be renamed while it is read.
//
// mmap=false (the default) uses classic pread/pwrite. With mmap, every byte
// streamed stays mapped into the process, so RSS grows with the amount of a
// movie watched (measured: 163 MB RSS after a 123 MB file, 123 MB of it the
// mapped file, versus a flat ~40 MB with classic). Those pages are reclaimable
// page cache, but they count against container/cgroup limits, Android's
// low-memory killer and anything reading RSS, and 32-bit builds cannot map
// files of 4 GiB or more at all. Classic costs ~100 ms of CPU per GB read
// (under 1 ms/s for a 4K stream) at equivalent throughput.
func newFileStorage(dir string, mmap bool, lists filmLists) storage.ClientImplCloser {
	client := storage.NewFileOpts(storage.NewFileClientOpts{
		ClientBaseDir: dir,
		TorrentDirMaker: func(baseDir string, _ *metainfo.Info, ih metainfo.Hash) string {
			return filepath.Join(baseDir, ih.HexString(), filesFolder)
		},
		// The names in a torrent are a stranger's: too long for Windows, "CON", "a:b", or twice the same.
		FilePathMaker: func(opts storage.FilePathMakerOpts) string {
			return strconv.Itoa(opts.Index)
		},
		PieceCompletion: lists,
		CheckFile:       lists.cache().checkFile,
		UsePartFiles:    g.Some(false),
		SkipEmptyFiles:  true,
		DisableMmap:     !mmap,
	})
	return &filmStorage{client, lists.cache()}
}

type filmLists interface {
	storage.PieceCompletion
	cache() *pieceLists
}

func (l *pieceLists) cache() *pieceLists { return l }

type filmStorage struct {
	storage.ClientImplCloser
	lists *pieceLists
}

// OpenTorrent looks at the files and can wait for the disk, so nobody may call it with the lock of the
// client (see openStorage). Close is called with that lock, and does its work in the background.
func (s *filmStorage) OpenTorrent(ctx context.Context, info *metainfo.Info, hash metainfo.Hash) (storage.TorrentImpl, error) {
	leave := s.lists.enter(hash)
	torrent, err := s.ClientImplCloser.OpenTorrent(ctx, info, hash)
	if err != nil {
		leave()
		return storage.TorrentImpl{}, err
	}
	f := &cachedFilm{torrent: torrent, list: s.lists.list(hash)}
	if err := f.list.invalidate(); err != nil {
		f.close()
		leave()
		return storage.TorrentImpl{}, err
	}
	return storage.TorrentImpl{
		Piece:        func(p metainfo.Piece) storage.PieceImpl { return &cachedPiece{f, p} },
		CloseWriters: f.closeWriters,
		Close: func() error {
			if !f.closed.Swap(true) {
				go func() {
					f.close()
					leave()
				}()
			}
			return nil
		},
	}, nil
}

// A sparse write near the end can hide missing data at the beginning.
func (l *pieceLists) checkFile(hash metainfo.Hash, info *metainfo.Info, index int, file metainfo.FileInfo, disk storage.FileState) error {
	p := l.list(hash)
	p.mu.Lock()
	for len(p.ids) <= index {
		p.ids = append(p.ids, 0)
	}
	old := p.ids[index]
	p.ids[index] = disk.ID
	end := file.EndPieceIndex(info.PieceLength)
	if old != 0 && old != disk.ID {
		// Even a full-length replacement can be a sparse file.
		for i := file.BeginPieceIndex(info.PieceLength); i < end; i++ {
			p.lose(i, pieceUnknown)
		}
	}
	if disk.Size != file.Length {
		begin := min(end-1, int((file.TorrentOffset+min(disk.Size, file.Length))/info.PieceLength))
		if p.others == pieceMissing {
			end = min(end, len(p.pieces))
		}
		for i := begin; i < end; i++ {
			p.lose(i, pieceMissing)
		}
	}
	p.mu.Unlock()
	if disk.Initial {
		return nil // Save all losses together before publishing the list.
	}
	return p.invalidate()
}

type cachedFilm struct {
	closed  atomic.Bool
	users   sync.RWMutex
	torrent storage.TorrentImpl
	list    *pieceList
}

// use keeps the film open until users.RUnlock.
func (f *cachedFilm) use() error {
	if f.closed.Load() {
		return fs.ErrClosed
	}
	f.users.RLock()
	if f.closed.Load() {
		f.users.RUnlock()
		return fs.ErrClosed
	}
	return nil
}

func (f *cachedFilm) closeWriters() error {
	if err := f.use(); err != nil {
		return err
	}
	defer f.users.RUnlock()
	return f.torrent.CloseWriters()
}

func (f *cachedFilm) close() {
	f.users.Lock() // Everybody who got in before has left.
	defer f.users.Unlock()
	if err := f.torrent.Close(); err != nil {
		logging.For("engine").Error("closing cached film", "err", err)
	}
}

type cachedPiece struct {
	*cachedFilm
	p metainfo.Piece
}

func (c *cachedPiece) Completion() storage.Completion {
	if c.closed.Load() {
		return storage.Completion{Ok: true}
	}
	return c.list.completion(c.p.Index())
}

func (c *cachedPiece) MarkComplete() error {
	if err := c.use(); err != nil {
		return err
	}
	defer c.users.RUnlock()
	return c.torrent.Piece(c.p).MarkComplete()
}

func (c *cachedPiece) MarkNotComplete() error {
	if err := c.use(); err != nil {
		return err
	}
	defer c.users.RUnlock()
	return c.torrent.Piece(c.p).MarkNotComplete()
}

func (c *cachedPiece) ReadAt(b []byte, off int64) (int, error) {
	if err := c.use(); err != nil {
		return 0, err
	}
	defer c.users.RUnlock()
	n, err := c.torrent.Piece(c.p).ReadAt(b, off)
	// The client can still remember a piece lost when another writer
	// found that the film had disappeared.
	if c.list.lost(c.p.Index()) {
		return 0, io.EOF
	}
	return n, err
}

func (c *cachedPiece) WriteAt(b []byte, off int64) (int, error) {
	if err := c.use(); err != nil {
		return 0, err
	}
	defer c.users.RUnlock()
	if err := c.list.beforeWrite(c.p.Index()); err != nil {
		return 0, err
	}
	return c.torrent.Piece(c.p).WriteAt(b, off)
}

func (c *cachedPiece) WriteTo(w io.Writer) (int64, error) {
	if err := c.use(); err != nil {
		return 0, err
	}
	defer c.users.RUnlock()
	return c.torrent.Piece(c.p).(io.WriterTo).WriteTo(w)
}
