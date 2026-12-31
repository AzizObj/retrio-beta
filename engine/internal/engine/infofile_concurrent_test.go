// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package engine

import (
	"bytes"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

func TestTwoViewersGiveTheSameTorrentItsDescription(t *testing.T) {
	m := start(t, t.TempDir())
	_, mi := newPayloadTorrent(t, t.TempDir(), 16<<10, 1)
	key := mi.HashInfoBytes().HexString()
	current, err := m.EnsureEngine(key, types.AddOptions{})
	if err != nil {
		t.Fatal(err)
	}
	var raw bytes.Buffer
	if err := mi.Write(&raw); err != nil {
		t.Fatal(err)
	}
	start := make(chan struct{})
	var callers sync.WaitGroup
	for range 2 {
		callers.Go(func() {
			<-start
			got, err := m.EnsureEngine(key, types.AddOptions{MetaInfo: raw.Bytes()})
			if err != nil || got != current {
				t.Errorf("description opened a different torrent: %v", err)
			}
		})
	}
	close(start)
	callers.Wait()
	e := current.(*engine)
	select {
	case <-e.t.GotInfo():
	case <-time.After(time.Second):
		t.Fatal("the first torrent did not get its description")
	}
	if err := m.RemoveEngine(key); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(e.path); !os.IsNotExist(err) {
		t.Fatalf("cache folder survived removal: %v", err)
	}
}

func TestDamagedAndHugeDescriptionsAreIgnored(t *testing.T) {
	dir := t.TempDir()
	_, mi := newPayloadTorrent(t, t.TempDir(), 16<<10, 1)
	key := mi.HashInfoBytes().HexString()
	path := filepath.Join(dir, infoFile)
	if err := os.WriteFile(path, mi.InfoBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(loadInfo(dir, key), mi.InfoBytes) {
		t.Fatal("a complete description was ignored")
	}
	for _, size := range []int64{int64(len(mi.InfoBytes) - 1), 17 << 20} {
		if err := os.Truncate(path, size); err != nil {
			t.Fatal(err)
		}
		if loadInfo(dir, key) != nil {
			t.Fatalf("accepted damaged info of size %d", size)
		}
	}
}

func TestDeletingAFilmWhileItsDescriptionIsSaved(t *testing.T) {
	_, mi := newPayloadTorrent(t, t.TempDir(), 16<<10, 1)
	m, e := newTestEngine(t, 32<<10, mi)
	start := make(chan struct{})
	saved := make(chan error, 1)
	go func() {
		<-start
		saved <- e.saveInfo()
	}()
	close(start)
	if err := m.RemoveEngine(e.infoHash); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-saved:
		if err != nil && !os.IsNotExist(err) {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("the metadata write did not finish")
	}
	if _, err := os.Stat(e.path); !os.IsNotExist(err) {
		t.Fatalf("the write left behind a deleted film: %v", err)
	}
}
