// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package engine

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	g "github.com/anacrolix/generics"
	"github.com/anacrolix/torrent/metainfo"
	"github.com/anacrolix/torrent/storage"
)

func piece(index int) metainfo.PieceKey {
	return metainfo.PieceKey{InfoHash: metainfo.NewHashFromHex(oldest), Index: index}
}

func expectPieces(t *testing.T, lists *pieceLists, want map[int]storage.Completion) {
	t.Helper()
	for index, w := range want {
		if got, err := lists.Get(piece(index)); err != nil || got != w {
			t.Errorf("piece %d is %+v (%v), want %+v", index, got, err, w)
		}
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

var (
	complete = storage.Completion{Ok: true, Complete: true}
	missing  = storage.Completion{Ok: true}
	unknown  = storage.Completion{}
)

func TestPieceList(t *testing.T) {
	dir := t.TempDir()
	folder := filepath.Join(dir, oldest)
	lists := newPieceLists(dir)
	expectPieces(t, lists, map[int]storage.Completion{0: missing, 9999: missing})

	must(t, os.MkdirAll(filepath.Join(folder, filesFolder), 0o700))
	must(t, os.WriteFile(filepath.Join(folder, filesFolder, "film.mkv"), nil, 0o600))
	for _, index := range []int{3, 4, 70} {
		must(t, lists.Set(piece(index), g.Some(true)))
	}
	must(t, lists.Checkpoint([]metainfo.PieceKey{piece(3), piece(70)}))
	expectPieces(t, lists, map[int]storage.Completion{2: missing, 3: complete, 4: complete, 70: complete, 71: missing})

	// Piece 4 was not on the disk for certain.
	lists = newPieceLists(dir)
	expectPieces(t, lists, map[int]storage.Completion{2: missing, 3: complete, 4: unknown, 70: complete, 71: missing})

	// A piece that is complete already stays safe.
	must(t, lists.Set(piece(3), g.Some(true)))
	expectPieces(t, newPieceLists(dir), map[int]storage.Completion{3: complete, 70: complete})

	// A piece that isn't complete any more must not be so after a sudden end either.
	must(t, lists.Set(piece(3), g.Some(false)))
	must(t, lists.Set(piece(70), g.None[bool]()))
	expectPieces(t, lists, map[int]storage.Completion{3: missing, 70: unknown})
	expectPieces(t, newPieceLists(dir), map[int]storage.Completion{2: missing, 3: missing, 70: unknown})

	// The next list is right again.
	must(t, lists.Set(piece(5), g.Some(true)))
	must(t, lists.Checkpoint([]metainfo.PieceKey{piece(5)}))
	expectPieces(t, newPieceLists(dir), map[int]storage.Completion{2: missing, 3: missing, 5: complete, 70: unknown})

	must(t, os.RemoveAll(folder))
	lists.wait(piece(0).InfoHash)
	expectPieces(t, lists, map[int]storage.Completion{5: missing})
}

func TestPieceListIsSavedAfterAnError(t *testing.T) {
	dir := t.TempDir()
	folder := filepath.Join(dir, oldest)
	inTheWay := filepath.Join(folder, listFile)
	must(t, os.MkdirAll(inTheWay, 0o700))
	lists := newPieceLists(dir)
	must(t, lists.Set(piece(7), g.Some(true)))
	if lists.Checkpoint([]metainfo.PieceKey{piece(7)}) == nil {
		t.Fatal("no error")
	}
	must(t, os.Remove(inTheWay))
	must(t, lists.Checkpoint([]metainfo.PieceKey{piece(7)}))
	expectPieces(t, newPieceLists(dir), map[int]storage.Completion{7: complete})
}

// slowDisk takes its time to save something.
type slowDisk struct{ *pieceLists }

func (d slowDisk) Checkpoint(pieces []metainfo.PieceKey) error {
	time.Sleep(1500 * time.Millisecond)
	return d.pieceLists.Checkpoint(pieces)
}

func TestNobodyWaitsForTheDisk(t *testing.T) {
	t.Parallel()
	const pieces = 50
	dir := t.TempDir()
	files := newFileStorage(dir, false, slowDisk{newPieceLists(dir)})
	defer files.Close()
	info := &metainfo.Info{Name: "film.mkv", PieceLength: 1 << 14, Length: pieces << 14, Pieces: make([]byte, pieces*20)}
	film, err := files.OpenTorrent(context.Background(), info, piece(0).InfoHash)
	must(t, err)
	for index := range pieces {
		p := film.Piece(info.Piece(index))
		_, err := p.WriteAt(make([]byte, 1<<14), 0)
		must(t, err)
		within(t, 200*time.Millisecond, "a complete piece", func() { must(t, p.MarkComplete()) })
		time.Sleep(40 * time.Millisecond)
	}
	// Nothing more comes. The disk gets all of it all the same.
	want := map[int]storage.Completion{0: complete, pieces / 2: complete, pieces - 1: complete}
	for ended := time.Now().Add(6 * time.Second); time.Now().Before(ended); time.Sleep(100 * time.Millisecond) {
		if last, _ := newPieceLists(dir).Get(piece(pieces - 1)); last == complete {
			break
		}
	}
	expectPieces(t, newPieceLists(dir), want)
	must(t, film.Close())
}

func TestDamagedPieceList(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, oldest, listFile)
	must(t, os.MkdirAll(filepath.Join(dir, oldest, filesFolder), 0o700))
	must(t, os.WriteFile(filepath.Join(dir, oldest, filesFolder, "film.mkv"), nil, 0o600))
	lists := newPieceLists(dir)
	for i := range 3000 {
		must(t, lists.Set(piece(i), g.Some(true)))
	}
	must(t, lists.Checkpoint([]metainfo.PieceKey{piece(7)}))
	good, err := os.ReadFile(path)
	must(t, err)

	for name, damaged := range map[string][]byte{
		"empty":     {},
		"short":     good[:4],
		"cut":       good[:len(good)/2],
		"longer":    append(append([]byte{}, good...), 0),
		"zeros":     make([]byte, len(good)),
		"other bit": append(append([]byte{}, good[:100]...), append([]byte{good[100] ^ 1}, good[101:]...)...),
	} {
		t.Run(name, func(t *testing.T) {
			must(t, os.WriteFile(path, damaged, 0o600))
			expectPieces(t, newPieceLists(dir), map[int]storage.Completion{0: unknown, 7: unknown, 5000: unknown})
		})
	}
}

type pausedDisk struct {
	*pieceLists
	flushed chan struct{}
	resume  chan struct{}
	saved   chan struct{}
}

func (d *pausedDisk) Checkpoint(keys []metainfo.PieceKey) error {
	select {
	case <-d.flushed:
		return d.pieceLists.Checkpoint(keys)
	default:
		close(d.flushed)
	}
	<-d.resume
	err := d.pieceLists.Checkpoint(keys)
	close(d.saved)
	return err
}

func TestAReplacementNeedsItsOwnFlush(t *testing.T) {
	dir := t.TempDir()
	d := &pausedDisk{newPieceLists(dir), make(chan struct{}), make(chan struct{}), make(chan struct{})}
	files := newFileStorage(dir, false, d)
	defer files.Close()
	film, first, last := openFilm(t, files)
	defer film.Close()
	defer func() {
		select {
		case <-d.resume:
		default:
			close(d.resume)
		}
	}()
	writePiece(t, first, "aaaa")
	writePiece(t, last, "zzzz")
	select {
	case <-d.flushed:
	case <-time.After(4 * time.Second):
		t.Fatal("no flush")
	}
	must(t, first.MarkNotComplete())
	writePiece(t, first, "bbbb")
	close(d.resume)
	<-d.saved
	afterKill := newPieceLists(dir)
	expectPieces(t, afterKill, map[int]storage.Completion{0: unknown, 1: complete})
	expectPieces(t, d.pieceLists, map[int]storage.Completion{0: complete})
}

func TestARepairStopsIfTheOldListCannotBeInvalidated(t *testing.T) {
	dir := t.TempDir()
	files := newFileStorage(dir, false, newPieceLists(dir))
	defer files.Close()
	film, first, _ := openFilm(t, files)
	writePiece(t, first, "good")
	must(t, film.Close())
	must(t, files.Close())
	files = newFileStorage(dir, false, newPieceLists(dir))
	defer files.Close()
	film, first, _ = openFilm(t, files)
	defer film.Close()
	_, err := first.ReadAt(make([]byte, 4), 0)
	must(t, err)
	if !first.Completion().Complete {
		t.Fatal("first piece was not saved")
	}
	path := filepath.Join(dir, oldest, listFile)
	must(t, os.Rename(path, path+".old"))
	must(t, os.Mkdir(path, 0700))
	must(t, os.WriteFile(filepath.Join(path, "busy"), nil, 0600))
	if first.MarkNotComplete() == nil {
		t.Fatal("the old list could not be invalidated")
	}
	if _, err = first.WriteAt([]byte("bad!"), 0); err == nil {
		t.Error("overwrote a piece still marked complete")
	}
	must(t, os.RemoveAll(path))
	must(t, os.Rename(path+".old", path))
	must(t, first.MarkNotComplete())
	_, err = first.WriteAt([]byte("half"), 0)
	must(t, err)
	if c, _ := newPieceLists(dir).Get(piece(0)); c.Complete {
		t.Error("restart trusts an unfinished repair")
	}
}

func TestARepairKeepsTheRestOfTheFilm(t *testing.T) {
	dir := t.TempDir()
	must(t, os.MkdirAll(filepath.Join(dir, oldest), 0700))
	lists := newPieceLists(dir)
	must(t, lists.Set(piece(0), g.Some(true)))
	must(t, lists.Set(piece(1), g.Some(true)))
	must(t, lists.Checkpoint([]metainfo.PieceKey{piece(0), piece(1)}))
	must(t, lists.Set(piece(0), g.Some(false)))
	expectPieces(t, newPieceLists(dir), map[int]storage.Completion{0: missing, 1: complete})
}

func TestAViewerReturnsWhileTheOldFilmIsStillClosing(t *testing.T) {
	dir := t.TempDir()
	d := &pausedDisk{newPieceLists(dir), make(chan struct{}), make(chan struct{}), make(chan struct{})}
	files := newFileStorage(dir, false, d)
	defer files.Close()
	film, first, _ := openFilm(t, files)
	writePiece(t, first, "head")
	must(t, film.Close())
	<-d.flushed
	time.AfterFunc(50*time.Millisecond, func() { close(d.resume) })
	next, beginning, _ := openFilm(t, files)
	defer next.Close()
	data := make([]byte, 4)
	_, err := beginning.ReadAt(data, 0)
	must(t, err)
	if string(data) != "head" || beginning.Completion() != complete {
		t.Fatal("lost the beginning on reopen")
	}
}
