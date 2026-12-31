// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package engine

import (
	"errors"
	"io/fs"
	"testing"

	"github.com/anacrolix/torrent/metainfo"
)

func TestMemoryViewerCannotOpenAPieceLargerThanTheCache(t *testing.T) {
	const capacity = 32 << 10
	info := &metainfo.Info{Length: capacity + 1, PieceLength: 2 * capacity, Pieces: make([]byte, 20)}
	s := newMemStorage(capacity)
	t.Cleanup(func() { _ = s.Close() })
	if _, err := s.OpenTorrent(t.Context(), info, metainfo.Hash{1}); err == nil {
		t.Fatal("an entire piece will never fit in the cache")
	}
	info.Length = capacity
	if _, err := s.OpenTorrent(t.Context(), info, metainfo.Hash{2}); err != nil {
		t.Fatalf("a short piece fits: %v", err)
	}
}

func TestClosingAMemoryFilmRejectsALateChunk(t *testing.T) {
	const length = 16 << 10
	info := syntheticInfo(length, 1)
	s := newMemStorage(length)
	t.Cleanup(func() { _ = s.Close() })
	film, err := s.OpenTorrent(t.Context(), info, metainfo.Hash{1})
	if err != nil {
		t.Fatal(err)
	}
	piece := film.Piece(info.Piece(0))
	if err := film.Close(); err != nil {
		t.Fatal(err)
	}
	if n, err := piece.WriteAt([]byte{1}, 0); n != 0 || !errors.Is(err, fs.ErrClosed) {
		t.Fatalf("late write = %d, %v", n, err)
	}
	if s.used != 0 {
		t.Fatalf("a closed film left %d bytes in the cache", s.used)
	}
}
