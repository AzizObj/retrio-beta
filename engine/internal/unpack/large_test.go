// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package unpack

import (
	"archive/tar"
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestASmallDeviceLimitsRarDictionaries(t *testing.T) {
	for _, test := range []struct{ memory, want int64 }{{0, 256 << 20}, {64 << 20, 64 << 20}, {1 << 32, 256 << 20}} {
		h := New(Config{Dir: t.TempDir() + "/unpacked", Memory: test.memory})
		h.Close()
		if got := h.dictionarySize(); got != test.want {
			t.Errorf("with %d bytes: dictionary %d, want %d", test.memory, got, test.want)
		}
	}
}

type largeTar struct {
	header []byte
	size   int64
}

func (a largeTar) ReadAt(p []byte, off int64) (int, error) {
	for i := range p {
		at := off + int64(i) - int64(len(a.header))
		switch {
		case at < 0:
			p[i] = a.header[off+int64(i)]
		case at < a.size:
			p[i] = byte(at % 251)
		default:
			p[i] = 0
		}
	}
	return len(p), nil
}

func TestPlayerJumpsBeyondFourGiBInAnArchive(t *testing.T) {
	const size = int64(5<<30) + 147
	var header bytes.Buffer
	if err := tar.NewWriter(&header).WriteHeader(&tar.Header{Name: "film.mkv", Size: size}); err != nil {
		t.Fatal(err)
	}
	archive := largeTar{header.Bytes(), size}
	length := int64(header.Len()) + (size+511)/512*512 + 1024
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "film.tar", time.Time{}, io.NewSectionReader(archive, 0, length))
	}))
	t.Cleanup(source.Close)
	s := newStation(t, false)
	address := s.create("tar", []string{source.URL + "/film.tar"})
	for _, at := range []int64{(4 << 30) - 1024, size - 4096} {
		span := fmt.Sprintf("%d-%d", at, at+4095)
		res, got := get(t, address, span)
		want := make([]byte, 4096)
		_, _ = archive.ReadAt(want, int64(header.Len())+at)
		if res.StatusCode != 206 || res.Header.Get("Content-Range") != fmt.Sprintf("bytes %s/%d", span, size) || !bytes.Equal(got, want) {
			t.Fatalf("range %s: %s, %d bytes", span, res.Status, len(got))
		}
	}
}
