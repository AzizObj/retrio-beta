// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package engine

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/bencode"
	"github.com/anacrolix/torrent/metainfo"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

func TestPureV2TorrentUsesOneIdentityAndCacheFolder(t *testing.T) {
	film := []byte("film")
	root := sha256.Sum256(film)
	info, err := bencode.Marshal(&metainfo.Info{MetaVersion: 2, Name: "film", PieceLength: 16 << 10,
		FileTree: metainfo.FileTree{Dir: map[string]metainfo.FileTree{
			"film.mkv": {File: metainfo.FileTreeFile{Length: int64(len(film)), PiecesRoot: string(root[:])}},
		}},
	})
	if err != nil {
		t.Fatal(err)
	}
	mi := &metainfo.MetaInfo{InfoBytes: info}
	var raw bytes.Buffer
	if err := mi.Write(&raw); err != nil {
		t.Fatal(err)
	}
	hash := sha256.Sum256(info)
	key := fmt.Sprintf("%x", hash[:20])
	dir := t.TempDir()
	cache := filepath.Join(dir, key)
	m := start(t, dir)
	first, err := m.EnsureEngine(mi.HashInfoBytes().HexString(), types.AddOptions{MetaInfo: raw.Bytes()})
	if err != nil {
		t.Fatal(err)
	}
	second, err := m.EnsureEngine(key, types.AddOptions{MetaInfo: raw.Bytes()})
	if err != nil || second != first || first.InfoHash() != key {
		t.Fatalf("pure v2 torrent has more than one identity: %s, %v", first.InfoHash(), err)
	}
	if first.(*engine).path != cache {
		t.Fatal("the manager and the torrent use different cache folders")
	}
	deadline := time.Now().Add(time.Second)
	for !bytes.Equal(loadInfo(cache, key), info) {
		if time.Now().After(deadline) {
			t.Fatal("the description was not saved under the v2 hash")
		}
		time.Sleep(5 * time.Millisecond)
	}
	if err := m.Close(); err != nil {
		t.Fatal(err)
	}
	restarted := start(t, dir)
	third, err := restarted.EnsureEngine(key, types.AddOptions{})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-third.(*engine).t.GotInfo():
	case <-time.After(time.Second):
		t.Fatal("the torrent could not reopen using its cached description")
	}
}

func TestEmptyTorrentFilesDoNotFillTheDisk(t *testing.T) {
	dir := t.TempDir()
	storage := newFileStorage(dir, false, newPieceLists(dir))
	t.Cleanup(func() { _ = storage.Close() })
	info := &metainfo.Info{MetaVersion: 2, Name: "film", PieceLength: 16 << 10,
		FileTree: metainfo.FileTree{Dir: map[string]metainfo.FileTree{"empty": {}}}}
	hash := metainfo.Hash{1}
	data, err := storage.OpenTorrent(t.Context(), info, hash)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = data.Close() })
	if _, err := os.Stat(filepath.Join(dir, hash.HexString(), filesFolder, "0")); !os.IsNotExist(err) {
		t.Fatalf("empty entry appeared in the cache: %v", err)
	}
}

func TestVeryLargeAndDeepV2FileTreesAreRejected(t *testing.T) {
	const fileCount = 100_000
	var wide bytes.Buffer
	wide.WriteString("d9:file treed")
	for i := range fileCount {
		_, _ = fmt.Fprintf(&wide, "6:%06dd0:d6:lengthi0eee", i)
	}
	wide.WriteString("e12:meta versioni2e4:name4:film12:piece lengthi16384ee")
	deep := "d9:file tree" + strings.Repeat("d1:a", 100) + "d0:d6:lengthi0eee" +
		strings.Repeat("e", 100) + "12:meta versioni2e4:name4:film12:piece lengthi16384ee"
	for _, tree := range []struct{ name, raw, want string }{
		{"wide", wide.String(), "too many file tree entries"},
		{"deep", deep, "nesting depth"},
	} {
		t.Run(tree.name, func(t *testing.T) {
			_, err := torrent.TorrentSpecFromMetaInfoErr(&metainfo.MetaInfo{InfoBytes: bencode.Bytes(tree.raw)})
			if err == nil || !strings.Contains(err.Error(), tree.want) {
				t.Fatalf("want %q, got %v", tree.want, err)
			}
		})
	}
}
