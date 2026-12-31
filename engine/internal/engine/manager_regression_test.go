// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package engine

import (
	"bytes"
	"context"
	"errors"
	"io"
	"testing"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

func TestTorrentMustMatchItsCacheFolder(t *testing.T) {
	m := start(t, t.TempDir())
	s := newSwarm(t, 16<<10, 16<<10)
	var raw bytes.Buffer
	if err := s.meta.Write(&raw); err != nil {
		t.Fatal(err)
	}
	for _, hash := range []string{"../other-folder", oldest} {
		if _, err := m.EnsureEngine(hash, types.AddOptions{MetaInfo: raw.Bytes()}); !errors.Is(err, types.ErrInvalidInfoHash) {
			t.Errorf("accepted the wrong cache key %q: %v", hash, err)
		}
	}
	if _, err := m.EnsureEngine(oldest+"&unexpected=value", types.AddOptions{}); !errors.Is(err, types.ErrInvalidInfoHash) {
		t.Errorf("accepted a non-hash as a magnet key: %v", err)
	}
}

type finishingReader struct {
	*fakeTorrentReader
	reading, canceled, finish chan struct{}
}

func (r finishingReader) Read([]byte) (int, error) {
	close(r.reading)
	<-r.currentCtx().Done()
	close(r.canceled)
	<-r.finish
	return 0, r.currentCtx().Err()
}

func (r finishingReader) Close() error {
	select {
	case <-r.finish:
		return nil
	default:
		return errors.New("storage closed while it was still in use")
	}
}

func TestLeavingWaitsForTheLastRead(t *testing.T) {
	tr := finishingReader{newFakeTorrentReader(), make(chan struct{}), make(chan struct{}), make(chan struct{})}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	p := &pinnedReader{
		tr: tr, e: &engine{reading: map[int]int{0: 2}, openReaders: 2},
		ctx: ctx, cancel: cancel, deadline: time.Now().Add(2 * time.Second),
	}
	read := make(chan error, 1)
	go func() { _, err := p.Read(make([]byte, 1)); read <- err }()
	<-tr.reading
	closed := make(chan error, 1)
	go func() { closed <- p.Close() }()
	<-tr.canceled
	select {
	case err := <-closed:
		t.Error(err)
	case <-time.After(25 * time.Millisecond):
	}
	close(tr.finish)
	if err := <-read; !errors.Is(err, context.Canceled) {
		t.Errorf("read ended with %v", err)
	}
	if t.Failed() {
		return
	}
	if err := <-closed; err != nil {
		t.Fatal(err)
	}
	if _, err := p.Seek(0, io.SeekStart); err == nil {
		t.Error("seek after closing succeeded")
	}
}
