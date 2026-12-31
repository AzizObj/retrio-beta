// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package engine

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/bencode"
	"github.com/anacrolix/torrent/metainfo"
	"github.com/anacrolix/torrent/storage"
)

type filmClosingStorage struct {
	closing, release chan struct{}
}

func (s filmClosingStorage) OpenTorrent(_ context.Context, _ *metainfo.Info, _ metainfo.Hash) (storage.TorrentImpl, error) {
	return storage.TorrentImpl{Close: func() error {
		close(s.closing)
		<-s.release
		return nil
	}}, nil
}

func TestClosingOneFilmLetsAnotherUseTheClient(t *testing.T) {
	cfg := torrent.NewDefaultClientConfig()
	cfg.DataDir = t.TempDir()
	cfg.DisableTCP, cfg.DisableUTP, cfg.NoDHT = true, true, true
	cfg.DisableTrackers, cfg.DisableWebtorrent, cfg.NoDefaultPortForwarding = true, true, true
	client, err := torrent.NewClient(cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { client.Close() })
	otherHash := metainfo.Hash{1}
	other, _ := client.AddTorrentInfoHash(otherHash)
	if other == nil {
		t.Fatal("missing second torrent")
	}
	info, err := bencode.Marshal(metainfo.Info{Name: "first", PieceLength: 16 << 10})
	if err != nil {
		t.Fatal(err)
	}
	mi := &metainfo.MetaInfo{InfoBytes: info}
	spec, err := torrent.TorrentSpecFromMetaInfoErr(mi)
	if err != nil {
		t.Fatal(err)
	}
	closing, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	finishClose := func() { once.Do(func() { close(release) }) }
	defer finishClose()
	spec.Storage = filmClosingStorage{closing, release}
	first, _, err := client.AddTorrentSpec(spec)
	if err != nil {
		t.Fatal(err)
	}
	dropped := make(chan struct{})
	go func() { first.Drop(); close(dropped) }()
	select {
	case <-closing:
	case <-time.After(time.Second):
		t.Fatal("the first storage did not start closing")
	}
	lookup := make(chan *torrent.Torrent, 1)
	go func() { current, _ := client.Torrent(otherHash); lookup <- current }()
	select {
	case current := <-lookup:
		if current != other {
			t.Error("lost the other film")
		}
	case <-time.After(200 * time.Millisecond):
		t.Error("the other film waited for the first film's storage")
	}
	select {
	case <-dropped:
		t.Error("Drop returned while its film's storage was open")
	default:
	}
	reopened := make(chan *torrent.Torrent, 1)
	go func() { torrent, _ := client.AddTorrentInfoHash(mi.HashInfoBytes()); reopened <- torrent }()
	select {
	case <-reopened:
		t.Fatal("the first film reopened while its storage was closing")
	case <-time.After(30 * time.Millisecond):
	}
	finishClose()
	select {
	case <-dropped:
	case <-time.After(time.Second):
		t.Fatal("Drop did not return after storage closed")
	}
	select {
	case current := <-reopened:
		if current == nil || current == first {
			t.Fatal("reopening did not create a fresh torrent")
		}
	case <-time.After(time.Second):
		t.Fatal("the first film did not reopen after storage closed")
	}
}
