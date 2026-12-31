package engine

import (
	"bytes"
	"io"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

// smallDisk makes the disk of an engine as small as size, and looks at it all the time. The answer tells the most that was used.
func smallDisk(t *testing.T, m *manager, size int64) (most *atomic.Int64) {
	most = &atomic.Int64{}
	m.narrow = narrow{least: 16 * mebibyte, more: 2 * mebibyte, behind: 2 * mebibyte, ahead: 9 * mebibyte, edge: mebibyte}
	m.room = func() (int64, error) {
		var used int64
		for _, e := range m.loaded() {
			used += e.t.BytesCompleted()
		}
		most.Store(max(most.Load(), used))
		return size - used, nil
	}
	done, ended := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(ended)
		for {
			select {
			case <-done:
				return
			case <-time.After(10 * time.Millisecond):
				m.keepRoom(-1)
			}
		}
	}()
	t.Cleanup(func() { close(done); <-ended })
	return most
}

func TestAFilmLargerThanTheDiskPlaysToItsEnd(t *testing.T) {
	const size, disk = 80 * mebibyte, 40 * mebibyte
	s := newSwarm(t, 256<<10, size)
	m := start(t, t.TempDir())
	most := smallDisk(t, m, disk)
	r := s.add(t, m, s.share(t, 30*mebibyte)).watch(t) // In 100 ms this takes as much of the room as the fastest line does in roomTick.
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		t.Fatal(err)
	}
	got := make([]byte, mebibyte)
	for at := 0; at < size; at += len(got) {
		if _, err := io.ReadFull(r, got); err != nil {
			t.Fatalf("at %d MB: %v", at/mebibyte, err)
		}
		if !bytes.Equal(got, s.film[at:at+len(got)]) {
			t.Fatalf("the bytes at %d MB are not those of the film", at/mebibyte)
		}
		time.Sleep(10 * time.Millisecond) // A viewer, not a copy.
	}
	if used := most.Load(); used > disk {
		t.Errorf("%d MB were on a disk of %d MB", used/mebibyte, disk/mebibyte)
	}
	for end := time.Now().Add(10 * time.Second); dirAllocated(m.cfg.CacheRoot) > disk; time.Sleep(50 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatalf("%d MB are still taken", dirAllocated(m.cfg.CacheRoot)/mebibyte)
		}
	}
	// Back to what is gone: it comes again.
	s.expect(t, r, 20*mebibyte, 4*mebibyte)
	s.expect(t, r, 0, 2*mebibyte)
}

// The list on the disk never calls a part complete whose space was given back.
func TestASmallDiskIsRemembered(t *testing.T) {
	const size = 64 * mebibyte
	s := newSwarm(t, 256<<10, size)
	m := start(t, t.TempDir())
	smallDisk(t, m, 40*mebibyte)
	seeder := s.share(t, 0)
	e := s.add(t, m, seeder)
	r := e.watch(t)
	for at := 0; at < 48*mebibyte; at += 4 * mebibyte {
		s.expect(t, r, at, 4*mebibyte)
		time.Sleep(30 * time.Millisecond)
	}
	cache := copyCache(t, m.cfg.CacheRoot) // Like after a power cut.
	again := start(t, cache)
	r = s.add(t, again, seeder).watch(t)
	for _, at := range []int{0, 10 * mebibyte, 30 * mebibyte, 44 * mebibyte} {
		s.expect(t, r, at, 2*mebibyte)
	}
}

func TestALargeDiskKeepsTheFilmWhole(t *testing.T) {
	s := newSwarm(t, 256<<10, 16*mebibyte)
	m := start(t, t.TempDir())
	smallDisk(t, m, 200*mebibyte)
	e := s.add(t, m, s.share(t, 0))
	s.expect(t, e.watch(t), 0, mebibyte)
	for end := time.Now().Add(20 * time.Second); dirAllocated(filepath.Join(m.cfg.CacheRoot, s.infoHash())) < 16*mebibyte; time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("the film doesn't come whole")
		}
	}
	if e.window != 0 {
		t.Error("it thinks that the disk is small")
	}
}

// A piece that comes again while its old place is given back waits, or it would go with the old one.
func TestNothingIsWrittenWhereAPieceLeaves(t *testing.T) {
	p := &pieceList{path: filepath.Join(t.TempDir(), listFile)}
	p.set(3, pieceWritten)
	p.forget(3)
	if !p.lost(3) || p.completion(3).Complete {
		t.Fatal("it can still be read")
	}
	written := make(chan error)
	go func() { written <- p.beforeWrite(3) }()
	select {
	case <-written:
		t.Fatal("it was written while it left")
	case <-time.After(50 * time.Millisecond):
	}
	if err := p.beforeWrite(4); err != nil {
		t.Fatal(err)
	}
	p.left(3, false)
	if err := <-written; err != nil || !p.lost(3) {
		t.Fatal(err, "it counts as whole before it is")
	}
	// A disk that takes nothing back leaves the piece as it was.
	p.set(5, pieceWritten)
	p.forget(5)
	p.left(5, true)
	if p.lost(5) || !p.completion(5).Complete {
		t.Error("a whole piece is lost")
	}
}

// Nothing more comes for a film that is whole, so there is no reason to take a part of it away.
func TestAWholeFilmStaysWhole(t *testing.T) {
	const size = 32 * mebibyte
	s := newSwarm(t, 256<<10, size)
	m := start(t, t.TempDir())
	e := s.add(t, m, s.share(t, 0))
	r := e.watch(t)
	s.expect(t, r, 0, mebibyte)
	for end := time.Now().Add(20 * time.Second); e.t.BytesCompleted() < size; time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("the film doesn't come whole")
		}
	}
	smallDisk(t, m, size+4*mebibyte)
	time.Sleep(200 * time.Millisecond)
	if left := e.t.BytesCompleted(); left < size {
		t.Errorf("%d MB of %d are left", left/mebibyte, size/mebibyte)
	}
}
