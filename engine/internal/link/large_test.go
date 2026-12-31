// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package link

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

type largeFilm struct{}

func (largeFilm) ReadAt(p []byte, off int64) (int, error) {
	for i := range p {
		p[i] = byte((off + int64(i)) % 251)
	}
	return len(p), nil
}

func TestPlayerJumpsBeyondFourGiB(t *testing.T) {
	const size = int64(5<<30) + 147
	far := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "film.mkv", time.Time{}, io.NewSectionReader(largeFilm{}, 0, size))
	}))
	t.Cleanup(far.Close)
	h := newHere(t)
	for _, at := range []int64{(4 << 30) - 1024, size - 4096} {
		span := fmt.Sprintf("%d-%d", at, at+4095)
		res := h.ask(t, far.URL+"/film.mkv", span)
		got, err := io.ReadAll(io.LimitReader(res.Body, 4097))
		want := make([]byte, 4096)
		_, _ = largeFilm{}.ReadAt(want, at)
		if err != nil || res.StatusCode != 206 || res.Header.Get("Content-Range") != fmt.Sprintf("bytes %s/%d", span, size) || !bytes.Equal(got, want) {
			t.Fatalf("range %s: %s, %d bytes, %v", span, res.Status, len(got), err)
		}
	}
}
