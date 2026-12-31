// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package noir

import (
	"bytes"
	"context"
	"io"
	"math/rand/v2"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/anacrolix/torrent/bencode"
	"github.com/anacrolix/torrent/metainfo"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

func TestChangingCacheModeKeepsBothViewersReading(t *testing.T) {
	const piece = 16 << 10
	film := make([]byte, 8*piece)
	_, _ = rand.NewChaCha8([32]byte{1}).Read(film)
	info := metainfo.Info{Name: "film.mkv", Length: int64(len(film)), PieceLength: piece}
	if err := info.GeneratePieces(func(metainfo.FileInfo) (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(film)), nil
	}); err != nil {
		t.Fatal(err)
	}
	rawInfo, err := bencode.Marshal(info)
	if err != nil {
		t.Fatal(err)
	}
	mi := metainfo.MetaInfo{InfoBytes: rawInfo}
	var raw bytes.Buffer
	if err := mi.Write(&raw); err != nil {
		t.Fatal(err)
	}
	const diskSize = float64(1 << 30)
	engines, store := newTestEngines(t, diskSize)
	key := mi.HashInfoBytes().HexString()
	folder := filepath.Join(engines.config.CacheRoot, key, "files")
	if err := os.MkdirAll(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folder, "0"), film, 0o600); err != nil {
		t.Fatal(err)
	}
	current, err := engines.EnsureEngine(key, types.AddOptions{MetaInfo: raw.Bytes()})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
	defer cancel()
	if err := current.Ready(ctx); err != nil {
		t.Fatal(err)
	}
	reader := func() io.ReadSeekCloser {
		t.Helper()
		r, _, err := current.NewReader(0)
		if err != nil {
			t.Fatal(err)
		}
		timer := time.AfterFunc(4*time.Second, func() { _ = r.Close() })
		t.Cleanup(func() { timer.Stop(); _ = r.Close() })
		return r
	}
	read := func(r io.ReadSeeker, off int64) {
		t.Helper()
		if _, err := r.Seek(off, io.SeekStart); err != nil {
			t.Fatal(err)
		}
		var b [32]byte
		if _, err := io.ReadFull(r, b[:]); err != nil || !bytes.Equal(b[:], film[off:off+int64(len(b))]) {
			t.Fatalf("incorrect bytes at offset %d: %v", off, err)
		}
	}
	first := reader()
	read(first, 0)
	store.set("cacheSize", float64(0))
	if again, err := engines.EnsureEngine(key, types.AddOptions{}); err != nil || again != current {
		t.Fatalf("memory setting interrupted the film: %v", err)
	}
	read(first, 4*piece)
	second := reader()
	read(second, 7*piece)
	store.set("cacheSize", diskSize)
	read(first, 0)
	read(second, 6*piece)
}
