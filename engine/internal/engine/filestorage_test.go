// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package engine

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/anacrolix/torrent/metainfo"
	"github.com/anacrolix/torrent/storage"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

// mappedAfterWrite writes and reads one piece through newFileStorage and
// reports whether the torrent file appears in this process's mappings.
func mappedAfterWrite(t *testing.T, mmap bool, name string) bool {
	t.Helper()
	const pieceLen = 256 << 10
	info := &metainfo.Info{Name: name, Length: 4 * pieceLen, PieceLength: pieceLen, Pieces: make([]byte, 20*4)}
	dir := t.TempDir()
	st := newFileStorage(dir, mmap, newPieceLists(dir))
	t.Cleanup(func() { _ = st.Close() })
	ih := metainfo.Hash{3}
	tor, err := st.OpenTorrent(context.Background(), info, ih)
	if err != nil {
		t.Fatalf("OpenTorrent: %v", err)
	}
	t.Cleanup(func() {
		if tor.Close != nil {
			_ = tor.Close()
		}
	})
	p := tor.Piece(info.Piece(1))
	if _, err := p.WriteAt(make([]byte, pieceLen), 0); err != nil {
		t.Fatalf("write: %v", err)
	}
	if _, err := p.ReadAt(make([]byte, 16), 0); err != nil {
		t.Fatalf("read: %v", err)
	}
	// Data lands under <dir>/<infohash>, like storage.NewFileByInfoHash.
	if _, err := os.Stat(filepath.Join(dir, ih.HexString())); err != nil {
		t.Fatalf("expected infohash-partitioned layout: %v", err)
	}
	maps, err := os.ReadFile("/proc/self/maps")
	if err != nil {
		t.Fatal(err)
	}
	return strings.Contains(string(maps), name)
}

// TestFileStorageClassicByDefault checks the effect, not a flag: with the
// default (mmap=false) the torrent file must not be mapped into the process;
// with mmap=true it is (on 64-bit, where the mmap backend is available).
func TestFileStorageClassicByDefault(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("reads /proc/self/maps")
	}
	if mappedAfterWrite(t, false, "probe-classic.mkv") {
		t.Fatal("default file storage memory-maps torrent files")
	}
	if runtime.GOARCH == "amd64" || runtime.GOARCH == "arm64" {
		if !mappedAfterWrite(t, true, "probe-mmap.mkv") {
			t.Fatal("mmap=true did not map the file: the detection would miss a regression")
		}
	}
}

func openFilm(t *testing.T, files storage.ClientImplCloser) (storage.TorrentImpl, storage.PieceImpl, storage.PieceImpl) {
	t.Helper()
	info := &metainfo.Info{Name: "film.mkv", Length: 8, PieceLength: 4, Pieces: make([]byte, 40)}
	film, err := files.OpenTorrent(t.Context(), info, piece(0).InfoHash)
	must(t, err)
	return film, film.Piece(info.Piece(0)), film.Piece(info.Piece(1))
}

func writePiece(t *testing.T, p storage.PieceImpl, data string) {
	t.Helper()
	_, err := p.WriteAt([]byte(data), 0)
	must(t, err)
	must(t, p.MarkComplete())
}

func TestADeletedFilmCannotFinishPiecesInItsReplacement(t *testing.T) {
	dir := t.TempDir()
	lists := newPieceLists(dir)
	files := newFileStorage(dir, false, lists)
	defer files.Close()
	film, oldFirst, oldLast := openFilm(t, files)
	_, err := oldFirst.WriteAt([]byte("old!"), 0)
	must(t, err)
	must(t, film.Close())
	lists.wait(piece(0).InfoHash)
	must(t, os.RemoveAll(filepath.Join(dir, oldest)))
	if _, err := os.Stat(filepath.Join(dir, oldest)); !os.IsNotExist(err) {
		t.Fatalf("the old folder survived deletion: %v", err)
	}
	film, first, last := openFilm(t, files)
	defer film.Close()
	writePiece(t, last, "tail")
	_ = oldFirst.MarkComplete()
	_ = oldLast.MarkNotComplete()
	if first.Completion().Complete || !last.Completion().Complete {
		t.Fatal("a late hash result changed the new film")
	}
	if _, err := oldFirst.WriteAt([]byte("old!"), 0); err == nil {
		t.Fatal("a closed torrent wrote into the new film")
	}
}

func TestAJumpAfterDeletingTheFilmDoesNotFillTheBeginning(t *testing.T) {
	dir := t.TempDir()
	files := newFileStorage(dir, false, newPieceLists(dir))
	film, first, _ := openFilm(t, files)
	writePiece(t, first, "head")
	must(t, film.Close())
	must(t, files.Close())
	must(t, os.Remove(filepath.Join(dir, oldest, filesFolder, "0")))
	files = newFileStorage(dir, false, newPieceLists(dir))
	defer files.Close()
	film, first, last := openFilm(t, files)
	defer film.Close()
	_, err := last.WriteAt([]byte("tail"), 0)
	must(t, err)
	if first.Completion().Complete {
		t.Error("sparse hole marked complete")
	}
	if c, _ := newPieceLists(dir).Get(piece(0)); c.Complete {
		t.Error("a kill would leave the hole marked complete")
	}
}

func TestOpeningAFilmDoesNotKeepAnotherViewerWaiting(t *testing.T) {
	slow, other := newSwarm(t, 1<<14, 1<<16), newSwarm(t, 1<<14, 1<<15)
	engines := start(t, t.TempDir())
	leave := engines.lists.enter(slow.meta.HashInfoBytes()) // Its old files are still being closed.
	defer leave()
	within(t, 150*time.Millisecond, "opening two films", func() {
		slow.add(t, engines)
		other.add(t, engines)
		engines.AllStats()
	})
}

func TestAViewerIsThereBeforeTheFiles(t *testing.T) {
	s := newSwarm(t, 1<<14, 1<<18)
	engines := start(t, t.TempDir())
	leave := engines.lists.enter(s.meta.HashInfoBytes())
	r := s.add(t, engines, s.share(t, 0)).watch(t)
	time.AfterFunc(100*time.Millisecond, leave)
	s.expect(t, r, len(s.film)/2, len(s.film)/2)
	s.expect(t, r, 0, len(s.film)/2)
}

func TestAFilmThatIsHereIsNotReadAgain(t *testing.T) {
	s := newSwarm(t, 1<<14, 1<<18)
	dir := t.TempDir()
	engines := start(t, dir)
	s.expect(t, s.add(t, engines, s.share(t, 0)).watch(t), 0, len(s.film))
	must(t, engines.Close())

	engines = start(t, dir)
	e := s.add(t, engines)
	s.expect(t, e.watch(t), 0, len(s.film))
	stats := e.t.Stats()
	if n := stats.BytesHashed.Int64(); n != 0 {
		t.Fatalf("%d bytes of a finished film were checked again", n)
	}
}

// The player asks again with the hash alone after the engine ended in the middle of a film.
func TestAFilmThatIsHereNeedsNobody(t *testing.T) {
	s := newSwarm(t, 1<<14, 1<<18)
	dir := t.TempDir()
	described := filepath.Join(dir, s.infoHash(), infoFile)
	open := func() (*manager, *engine) {
		engines := start(t, dir)
		e, err := engines.EnsureEngine(s.infoHash(), types.AddOptions{})
		must(t, err)
		return engines, e.(*engine)
	}
	saved := func() {
		t.Helper()
		for range 200 {
			if loadInfo(filepath.Join(dir, s.infoHash()), s.infoHash()) != nil {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatal("the description is not on the disk")
	}

	engines, e := open()
	e.t.AddClientPeer(s.share(t, 0))
	<-e.t.GotInfo()
	s.expect(t, e.watch(t), 0, len(s.film))
	saved()
	must(t, engines.Close())

	engines, e = open()
	if e.t.Info() == nil {
		t.Fatal("the engine asks others what the film is")
	}
	s.expect(t, e.watch(t), 0, len(s.film))
	must(t, engines.Close())

	must(t, os.WriteFile(described, []byte("damaged"), 0o600))
	engines, e = open()
	if e.t.Info() != nil {
		t.Fatal("a damaged description was believed")
	}
	e.t.AddClientPeer(s.share(t, 0))
	<-e.t.GotInfo()
	s.expect(t, e.watch(t), 0, len(s.film))
	saved()

	must(t, engines.RemoveEngine(s.infoHash()))
	if _, err := os.Stat(filepath.Dir(described)); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("something of a deleted film is still here: %v", err)
	}
}

func TestADescriptionCanComeLater(t *testing.T) {
	s := newSwarm(t, 1<<14, 1<<18)
	engines := start(t, t.TempDir())
	known, err := engines.EnsureEngine(s.infoHash(), types.AddOptions{})
	must(t, err)
	if known.(*engine).t.Info() != nil {
		t.Fatal("nobody said what the film is")
	}
	s.meta.Announce = "http://tracker.example/announce"
	e := s.add(t, engines, s.share(t, 0))
	if e != known {
		t.Fatal("the torrent was added again")
	}
	if got := e.t.Metainfo().AnnounceList; !slices.ContainsFunc(got, func(tier []string) bool { return slices.Contains(tier, s.meta.Announce) }) {
		t.Errorf("the tracker of the torrent file is missing in %v", got)
	}
	s.expect(t, e.watch(t), 0, len(s.film))
}

func TestAStrangerChoosesTheFileNames(t *testing.T) {
	dir := t.TempDir()
	files := newFileStorage(dir, false, newPieceLists(dir))
	defer files.Close()
	names := []string{
		"Agents of S.H.I.E.L.D.", "What? 1:2 <3>", "name ", "a", "A", "a", "CON.mkv", "nul", "name:stream", "C:movie",
		"a\\b", "..", "../../x", "", strings.Repeat("x", 300),
	}
	info := &metainfo.Info{Name: "../CON", PieceLength: 4, Pieces: make([]byte, 20*len(names))}
	for _, name := range names {
		info.Files = append(info.Files, metainfo.FileInfo{Path: []string{name}, Length: 4})
	}
	film, err := files.OpenTorrent(t.Context(), info, piece(0).InfoHash)
	must(t, err)
	defer film.Close()
	for i := range names {
		writePiece(t, film.Piece(info.Piece(i)), fmt.Sprintf("%4d", i))
	}
	for i, name := range names {
		got, err := os.ReadFile(filepath.Join(dir, oldest, filesFolder, strconv.Itoa(i)))
		if err != nil || string(got) != fmt.Sprintf("%4d", i) {
			t.Errorf("%q holds %q: %v", name, got, err)
		}
	}
	if all, _ := os.ReadDir(dir); len(all) != 1 {
		t.Errorf("%d folders instead of one", len(all))
	}
}

func TestWatchingManySmallFilesReleasesOldHandles(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("an open file prevents a rename on Windows")
	}
	dir := t.TempDir()
	files := newFileStorage(dir, false, newPieceLists(dir))
	defer files.Close()
	const count = 160
	info := &metainfo.Info{Name: "films", PieceLength: 1, Pieces: make([]byte, 20*count)}
	for i := range count {
		info.Files = append(info.Files, metainfo.FileInfo{Path: []string{strings.Repeat("x", i+1)}, Length: 1})
	}
	film, err := files.OpenTorrent(t.Context(), info, piece(0).InfoHash)
	must(t, err)
	defer film.Close()
	for i := range count {
		_, err = film.Piece(info.Piece(i)).WriteAt([]byte{1}, 0)
		must(t, err)
	}
	old := filepath.Join(dir, oldest, filesFolder, "0")
	must(t, os.Rename(old, old+".moved"))
	must(t, os.Rename(old+".moved", old))
}

func TestDroppingAFilmDoesNotWaitForTheLastFlush(t *testing.T) {
	dir := t.TempDir()
	files := newFileStorage(dir, false, slowDisk{newPieceLists(dir)})
	defer files.Close()
	film, first, _ := openFilm(t, files)
	writePiece(t, first, "head")
	within(t, 200*time.Millisecond, "dropping a film", func() { must(t, film.Close()) })
	must(t, files.Close())
	expectPieces(t, newPieceLists(dir), map[int]storage.Completion{0: complete})
}

func TestTheFilmDisappearsBeforeAJump(t *testing.T) {
	dir := t.TempDir()
	files := newFileStorage(dir, false, newPieceLists(dir))
	film, first, _ := openFilm(t, files)
	writePiece(t, first, "head")
	must(t, film.Close())
	must(t, files.Close())

	files = newFileStorage(dir, false, newPieceLists(dir))
	defer files.Close()
	film, first, last := openFilm(t, files)
	defer film.Close()
	until := time.Now().Add(2 * time.Second)
	for !first.Completion().Complete {
		if time.Now().After(until) {
			t.Fatal("the cached beginning was not found")
		}
		time.Sleep(time.Millisecond)
	}
	must(t, os.Remove(filepath.Join(dir, oldest, filesFolder, "0")))
	_, err := last.WriteAt([]byte("tail"), 0)
	must(t, err)
	if first.Completion().Complete {
		t.Error("the deleted beginning is still complete")
	}
	if n, err := first.ReadAt(make([]byte, 4), 0); n != 0 || err == nil {
		t.Error("a reader that remembered completion got the sparse hole")
	}
	if c, _ := newPieceLists(dir).Get(piece(0)); c.Complete {
		t.Error("a restart would trust the sparse hole")
	}
}

func TestClosingWritersWhileAnotherPieceArrives(t *testing.T) {
	dir := t.TempDir()
	files := newFileStorage(dir, false, newPieceLists(dir))
	defer files.Close()
	film, first, _ := openFilm(t, files)
	defer film.Close()
	data := []byte("head")
	_, err := first.WriteAt(data, 0)
	must(t, err)
	start := make(chan struct{})
	written := make(chan error, 1)
	go func() {
		<-start
		for range 500 {
			if _, err := first.WriteAt(data, 0); err != nil {
				written <- err
				return
			}
		}
		written <- nil
	}()
	close(start)
	for range 100 {
		must(t, film.CloseWriters())
		runtime.Gosched()
	}
	must(t, <-written)
	must(t, first.MarkComplete())
	got := make([]byte, 4)
	_, err = first.ReadAt(got, 0)
	must(t, err)
	if string(got) != string(data) {
		t.Fatalf("viewer got %q", got)
	}
}

func TestANewFileWithTheSameLengthIsChecked(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("Windows file identity")
	}
	dir := t.TempDir()
	files := newFileStorage(dir, false, newPieceLists(dir))
	film, first, last := openFilm(t, files)
	writePiece(t, first, "head")
	writePiece(t, last, "tail")
	must(t, film.Close())
	must(t, files.Close())
	path := filepath.Join(dir, oldest, filesFolder, "0")
	must(t, os.Remove(path))
	must(t, os.WriteFile(path, make([]byte, 8), 0600))
	files = newFileStorage(dir, false, newPieceLists(dir))
	defer files.Close()
	film, first, last = openFilm(t, files)
	defer film.Close()
	must(t, film.CloseWriters()) // Wait until storage has opened.
	if first.Completion().Complete || last.Completion().Complete {
		t.Fatal("a new file inherited the old film's pieces")
	}
}

func TestAViewerReturnsToAMappedFilm(t *testing.T) {
	dir := t.TempDir()
	files := newFileStorage(dir, true, newPieceLists(dir))
	film, first, last := openFilm(t, files)
	writePiece(t, first, "head")
	writePiece(t, last, "tail")
	must(t, film.Close())
	must(t, files.Close())
	expectPieces(t, newPieceLists(dir), map[int]storage.Completion{0: complete, 1: complete})

	files = newFileStorage(dir, true, newPieceLists(dir))
	defer files.Close()
	film, first, last = openFilm(t, files)
	defer film.Close()
	var got strings.Builder
	for _, p := range []storage.PieceImpl{first, last} {
		_, err := p.(io.WriterTo).WriteTo(&got)
		must(t, err)
		if p.Completion() != complete {
			t.Fatal("lost a flushed piece")
		}
	}
	if got.String() != "headtail" {
		t.Fatalf("read %q", got.String())
	}
}
