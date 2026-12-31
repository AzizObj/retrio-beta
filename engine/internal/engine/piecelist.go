// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package engine

import (
	"encoding/binary"
	"errors"
	"hash/crc32"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"sync"

	g "github.com/anacrolix/generics"
	"github.com/anacrolix/torrent/metainfo"
	"github.com/anacrolix/torrent/storage"
)

// listFile holds the list of a torrent, beside its files.
const listFile = "pieces"

// What is known of a piece.
const (
	pieceMissing byte = iota
	pieceUnknown      // The files may hold it. It has to be checked.
	pieceWritten      // It is complete, but the power could still go before the disk has all of it.
	pieceSafe         // It is complete and on the disk. Only these are complete in the file.
)

// pieceLists remembers which pieces of the torrents in the cache are complete, so that a film goes on
// at once instead of being read and checked first. Every torrent has a list of its own, which goes
// with its files. Without a list, or with a damaged one, the files are checked.
type pieceLists struct {
	dir string

	mu    sync.Mutex
	lists map[metainfo.Hash]*pieceList
	open  map[metainfo.Hash]chan struct{} // Closed when the film is.
}

// pieceList has a byte for each piece up to the last one that something was noted of.
type pieceList struct {
	path string
	disk sync.Mutex // Held while the file is written. Acquired before mu.

	mu       sync.Mutex
	pieces   []byte
	others   byte                  // What is known of the rest.
	ids      []uint64              // Which files on the disk the pieces are in. Zero is unknown.
	ahead    bool                  // The file doesn't have the last changes.
	invalid  bool                  // The file calls a lost piece complete. Nothing may be written until it doesn't.
	flushing map[int]bool          // The pieces of the flush that is running. False if one was lost since.
	revoked  map[int]bool          // Lost after the client was told that they are complete.
	leaving  map[int]chan struct{} // Their space goes back to the disk now. Closed when it did, and nobody writes there before.
}

func newPieceLists(dir string) *pieceLists {
	return &pieceLists{dir: dir, lists: make(map[metainfo.Hash]*pieceList), open: make(map[metainfo.Hash]chan struct{})}
}

func (l *pieceLists) list(hash metainfo.Hash) *pieceList {
	l.mu.Lock()
	p := l.lists[hash]
	l.mu.Unlock()
	if p == nil {
		loaded := loadPieceList(filepath.Join(l.dir, hash.HexString()))
		l.mu.Lock()
		p = l.lists[hash]
		if p == nil {
			p = loaded
			l.lists[hash] = p
		}
		l.mu.Unlock()
	}
	return p
}

func (l *pieceLists) Get(key metainfo.PieceKey) (storage.Completion, error) {
	return l.list(key.InfoHash).completion(key.Index), nil
}

func (p *pieceList) completion(i int) storage.Completion {
	p.mu.Lock()
	defer p.mu.Unlock()
	state := p.state(i)
	return storage.Completion{Complete: state >= pieceWritten, Ok: state != pieceUnknown}
}

func (l *pieceLists) Set(key metainfo.PieceKey, complete g.Option[bool]) error {
	p := l.list(key.InfoHash)
	p.mu.Lock()
	if complete.Ok && complete.Value {
		if p.leaving[key.Index] != nil {
			p.mu.Unlock()
			return nil // What was checked is about to go.
		}
		delete(p.revoked, key.Index)
		p.set(key.Index, max(p.state(key.Index), pieceWritten))
		p.mu.Unlock()
		return nil
	}
	state := pieceUnknown
	if complete.Ok {
		state = pieceMissing
	}
	p.lose(key.Index, state)
	p.mu.Unlock()
	return p.invalidate()
}

func (p *pieceList) lose(i int, state byte) {
	if p.state(i) >= pieceWritten {
		if p.revoked == nil {
			p.revoked = make(map[int]bool)
		}
		p.revoked[i] = true
	}
	if p.state(i) == pieceSafe {
		p.ahead, p.invalid = true, true
	}
	if _, ok := p.flushing[i]; ok {
		p.flushing[i] = false
	}
	if p.state(i) != state {
		p.set(i, state)
	}
}

// forget is for a piece whose place on the disk is needed for something else. The caller calls left when the place is free.
func (p *pieceList) forget(i int) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.lose(i, pieceMissing)
	if p.leaving == nil {
		p.leaving = make(map[int]chan struct{})
	}
	p.leaving[i] = make(chan struct{})
}

// left lets others write there again. A piece that is still whole can be used as before.
func (p *pieceList) left(i int, isWhole bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	close(p.leaving[i])
	delete(p.leaving, i)
	if isWhole {
		delete(p.revoked, i)
		p.set(i, pieceWritten)
	}
}

func (p *pieceList) lost(i int) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.revoked[i]
}

// A failed invalidation must stop even a caller that ignored MarkNotComplete's error.
func (p *pieceList) beforeWrite(i int) error {
	p.mu.Lock()
	for p.leaving[i] != nil {
		done := p.leaving[i]
		p.mu.Unlock()
		<-done
		p.mu.Lock()
	}
	if p.state(i) >= pieceWritten {
		p.lose(i, pieceMissing)
	}
	dirty := p.invalid
	p.mu.Unlock()
	if dirty {
		return p.invalidate()
	}
	return nil
}

func (p *pieceList) invalidate() error {
	p.mu.Lock()
	dirty := p.invalid
	p.mu.Unlock()
	if !dirty {
		return nil
	}
	return p.save(nil)
}

// BeginFlush records which writes the coming flush can cover. Losing a piece
// cancels its entry even if the replacement finishes before Checkpoint.
func (l *pieceLists) BeginFlush(keys []metainfo.PieceKey) {
	for _, key := range keys {
		p := l.list(key.InfoHash)
		p.mu.Lock()
		if p.flushing == nil {
			p.flushing = make(map[int]bool)
		}
		p.flushing[key.Index] = p.state(key.Index) == pieceWritten
		p.mu.Unlock()
	}
}

func (l *pieceLists) Checkpoint(keys []metainfo.PieceKey) error {
	lists := make(map[*pieceList][]int)
	for _, key := range keys {
		p := l.list(key.InfoHash)
		lists[p] = append(lists[p], key.Index)
	}
	for p, indices := range lists {
		if err := p.save(indices); err != nil {
			return err
		}
	}
	return nil
}

func (p *pieceList) save(indices []int) error {
	p.disk.Lock()
	defer p.disk.Unlock()
	p.mu.Lock()
	for _, i := range indices {
		current, tracked := p.flushing[i]
		delete(p.flushing, i)
		if (!tracked || current) && p.state(i) == pieceWritten {
			p.set(i, pieceSafe)
			p.ahead = true
		}
	}
	if !p.ahead && !p.invalid {
		p.mu.Unlock()
		return nil
	}
	data := p.encode()
	p.ahead = false // A loss while writing makes it true again.
	p.mu.Unlock()
	err := p.write(data)
	p.mu.Lock()
	if err != nil {
		p.ahead = true
	} else if !p.ahead {
		p.invalid = false
	}
	p.mu.Unlock()
	return err
}

// Keep the same file. A power cut must not undo an unlink or rename
// and bring back an older list after we overwrite the film.
func (p *pieceList) write(data []byte) error {
	f, err := os.OpenFile(p.path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0600)
	if err != nil {
		return err
	}
	_, err = f.Write(data)
	return errors.Join(err, f.Sync(), f.Close())
}

func (l *pieceLists) Persistent() bool { return true }

// enter waits until the film that had this hash before is closed. The caller calls leave when its own is.
func (l *pieceLists) enter(hash metainfo.Hash) (leave func()) {
	done := make(chan struct{})
	for {
		l.mu.Lock()
		before := l.open[hash]
		if before == nil {
			l.open[hash] = done
		}
		l.mu.Unlock()
		if before == nil {
			break
		}
		<-before
	}
	return func() {
		l.mu.Lock()
		delete(l.open, hash)
		delete(l.lists, hash)
		l.mu.Unlock()
		close(done)
	}
}

// wait returns when the film is closed and nothing of it is in use any more.
func (l *pieceLists) wait(hash metainfo.Hash) {
	l.enter(hash)()
}

func (l *pieceLists) Close() error {
	l.mu.Lock()
	hashes := slices.Collect(maps.Keys(l.open))
	l.mu.Unlock()
	for _, hash := range hashes {
		l.wait(hash)
	}
	return nil
}

func loadPieceList(folder string) *pieceList {
	list := &pieceList{path: filepath.Join(folder, listFile), others: pieceUnknown}
	data, err := os.ReadFile(list.path)
	if err != nil || !list.decode(data) {
		list.invalid = !os.IsNotExist(err)
		if files, err := os.ReadDir(filepath.Join(folder, filesFolder)); os.IsNotExist(err) || err == nil && len(files) == 0 {
			list.others = pieceMissing
		}
	}
	return list
}

func (p *pieceList) state(piece int) byte {
	if piece < len(p.pieces) {
		return p.pieces[piece]
	}
	return p.others
}

func (p *pieceList) set(piece int, state byte) {
	for len(p.pieces) <= piece {
		p.pieces = append(p.pieces, p.others)
	}
	p.pieces[piece] = state
}

// Older lists don't identify the files and must be checked once.
const listVersion byte = 0x80

func (p *pieceList) decode(data []byte) bool {
	if len(data) < 9 || crc32.ChecksumIEEE(data[4:]) != binary.LittleEndian.Uint32(data) {
		return false
	}
	others := data[4] ^ listVersion
	count := binary.LittleEndian.Uint32(data[5:])
	if others > pieceUnknown || uint64(count)*8 > uint64(len(data)-9) {
		return false
	}
	data = data[9:]
	pieces := data[int(count)*8:]
	for _, state := range pieces {
		if state > pieceUnknown && state != pieceSafe {
			return false
		}
	}
	p.ids = make([]uint64, count)
	for i := range p.ids {
		p.ids[i] = binary.LittleEndian.Uint64(data[i*8:])
	}
	p.others, p.pieces = others, pieces
	return true
}

func (p *pieceList) encode() []byte {
	data := make([]byte, 5, 9+8*len(p.ids)+len(p.pieces))
	data[4] = listVersion | p.others
	data = binary.LittleEndian.AppendUint32(data, uint32(len(p.ids)))
	for _, id := range p.ids {
		data = binary.LittleEndian.AppendUint64(data, id)
	}
	for _, state := range p.pieces {
		if state == pieceWritten {
			state = pieceUnknown
		}
		data = append(data, state)
	}
	binary.LittleEndian.PutUint32(data, crc32.ChecksumIEEE(data[4:]))
	return data
}
