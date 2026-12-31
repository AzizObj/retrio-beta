// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package unpack

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"io"
	"math"
	"testing"
	"time"
)

type archiveSource struct {
	data            []byte
	size            int64
	header, stopped chan struct{}
}

func (*archiveSource) name() string                             { return "archive" }
func (f *archiveSource) prepare(context.Context) (int64, error) { return f.size, nil }
func (f *archiveSource) open(ctx context.Context, off, length int64) (io.ReadCloser, error) {
	if off == 0 && f.header != nil {
		close(f.header)
		<-ctx.Done()
		close(f.stopped)
		return nil, ctx.Err()
	}
	return io.NopCloser(bytes.NewReader(f.data[off : off+length])), nil
}

func TestVolumesCannotMakeAnImpossibleFileSize(t *testing.T) {
	_, err := new(Handler).openArchive(t.Context(), "parts", []source{
		&archiveSource{size: math.MaxInt64}, &archiveSource{size: 1},
	}, "", choice{index: -1})
	if !errors.Is(err, errArchive) {
		t.Fatalf("impossible size: %v", err)
	}
}

func TestNegativeArchiveSpanIsRejected(t *testing.T) {
	f := webFile{head: []byte{1}}
	r, err := f.open(t.Context(), 0, -1)
	if r != nil {
		_ = r.Close()
	}
	if !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Fatalf("negative span: %v", err)
	}
}

func TestAViewerLeavingCancelsTheZipHeaderRead(t *testing.T) {
	data := zipped(t, zip.Store, entry{"film.mkv", film(150_000)})
	f := &archiveSource{data: data, size: int64(len(data)), header: make(chan struct{}), stopped: make(chan struct{})}
	items, err := new(Handler).openArchive(t.Context(), "zip", []source{f}, "", choice{index: -1})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan error, 1)
	go func() {
		r, err := items[0].parts[0].src.open(ctx, 0, 10)
		if r != nil {
			_ = r.Close()
		}
		done <- err
	}()
	select {
	case <-f.header:
	case <-time.After(time.Second):
		t.Fatal("the header was never requested")
	}
	cancel()
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Errorf("the viewer got %v", err)
	}
	select {
	case <-f.stopped:
	case <-time.After(time.Second):
		t.Fatal("the archive server is still sending the header")
	}
}

func TestLookingForAFileInCompressedTarHasALimit(t *testing.T) {
	data := gzipped(tarred(t, entry{"padding.txt", film(100_000)}, entry{"film.mkv", film(1000)}))
	f := &archiveSource{data: data, size: int64(len(data))}
	whole := join([]part{{src: f, size: f.size}})
	_, err := openTgz(t.Context(), whole, choice{index: 1}, 32<<10)
	if !errors.Is(err, errTooMuch) {
		t.Fatalf("looking past the limit: %v", err)
	}
}

func TestMissingChoiceOnlyFallsBackToOneFilm(t *testing.T) {
	want := choice{index: 8}
	film := item{name: "episode1.mkv", size: 1000}
	for _, tc := range []struct {
		name  string
		items []item
		ok    bool
	}{
		{"one film and its sample", []item{film, {name: "sample.mkv", size: 100}}, true},
		{"other episode is smaller", []item{film, {name: "episode2.mkv", size: 100}}, false},
		{"no video", []item{{name: "notes.txt", size: 1000}}, false},
		{"empty video", []item{{name: "film.mkv"}}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			it, ok := want.pick(tc.items)
			if ok != tc.ok || ok && it.name != film.name {
				t.Errorf("got %q, %t", it.name, ok)
			}
		})
	}
}
