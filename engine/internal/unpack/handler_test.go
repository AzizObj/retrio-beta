// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package unpack

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	lzstring "github.com/daku10/go-lz-string"
)

func TestTwoViewersOpenTheSameArchive(t *testing.T) {
	data := film(1000)
	shop, s := newShop(t), newStation(t, false)
	file := shop.add("film.rar", rar5(20_000, entry{"film.mkv", data})[0])
	body, err := json.Marshal([]string{file})
	if err != nil {
		t.Fatal(err)
	}
	packed, err := lzstring.CompressToEncodedURIComponent(string(body))
	if err != nil {
		t.Fatal(err)
	}
	start := make(chan struct{})
	var viewers sync.WaitGroup
	for range 12 {
		viewers.Go(func() {
			<-start
			w := httptest.NewRecorder()
			s.handler.Before(http.NotFoundHandler()).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/rar/create?lz="+url.QueryEscape(packed), nil))
			if w.Code != http.StatusOK || !bytes.Equal(w.Body.Bytes(), data) {
				t.Errorf("the viewer received %d with %d bytes", w.Code, w.Body.Len())
			}
		})
	}
	close(start)
	viewers.Wait()
	if n := shop.requests(); n != 1 {
		t.Errorf("the same archive was opened %d times", n)
	}
}

type waitingViewer struct {
	http.ResponseWriter
	ready, more chan struct{}
	once        sync.Once
}

func (w *waitingViewer) Write(p []byte) (int, error) {
	w.once.Do(func() {
		close(w.ready)
		<-w.more
	})
	return w.ResponseWriter.Write(p)
}

func TestUsenetViewerKeepsReadingAfterTheBoxIsReplaced(t *testing.T) {
	oldFilm, newFilm := film(1_000_000), film(30_000)
	news, shop, s := newNewsServer(t, "", ""), newShop(t), newStation(t, false)
	create := func(name string, data []byte) {
		addr := shop.add(name+".nzb", listOf(news.post(fmt.Sprintf("&quot;%s.mkv&quot;", name), name+".mkv", data, 10_000)))
		body, err := json.Marshal(nzbRequest{addr, []string{news.address(3)}})
		if err != nil {
			t.Fatal(err)
		}
		w := httptest.NewRecorder()
		s.handler.Before(http.NotFoundHandler()).ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/nzb/create/film", bytes.NewReader(body)))
		if w.Code != http.StatusOK {
			t.Fatalf("create %s: %d %s", name, w.Code, w.Body)
		}
	}
	create("old", oldFilm)
	path := "/nzb/stream/film"
	w := httptest.NewRecorder()
	viewer := &waitingViewer{ResponseWriter: w, ready: make(chan struct{}), more: make(chan struct{})}
	done := make(chan struct{})
	go func() {
		defer close(done)
		s.handler.Before(http.NotFoundHandler()).ServeHTTP(viewer, httptest.NewRequestWithContext(t.Context(), http.MethodGet, path, nil))
	}()
	defer func() {
		close(viewer.more)
		<-done
		if w.Code != http.StatusOK || !bytes.Equal(w.Body.Bytes(), oldFilm) {
			t.Errorf("the original film ended after %d bytes (%d)", w.Body.Len(), w.Code)
		}
	}()
	select {
	case <-viewer.ready:
	case <-done:
		t.Fatalf("the film never started: %d %s", w.Code, w.Body)
	case <-time.After(5 * time.Second):
		t.Fatal("the film never started")
	}
	create("new", newFilm)
	if _, data := get(t, s.URL+path, ""); !bytes.Equal(data, newFilm) {
		t.Error("a new viewer did not get the replacement")
	}
}

type rangedFilm struct {
	asked []byteSpan
}

func (*rangedFilm) name() string                           { return "film.mkv" }
func (*rangedFilm) prepare(context.Context) (int64, error) { return 100, nil }
func (f *rangedFilm) open(_ context.Context, off, length int64) (io.ReadCloser, error) {
	f.asked = append(f.asked, byteSpan{off, off + length})
	return io.NopCloser(strings.NewReader(strings.Repeat("x", int(length)))), nil
}

func TestViewerOnlyDownloadsTheRequestedBytes(t *testing.T) {
	for _, tc := range []struct {
		header  string
		ifRange string
		want    []byteSpan
	}{
		{"bytes=0-9", "", []byteSpan{{0, 10}}},
		{"bytes=10-14, 18-19, -2", "", []byteSpan{{10, 15}, {18, 20}, {98, 100}}},
		{"bytes=99-,-0", "", []byteSpan{{99, 100}}},
		{"bytes=10-14", `"old"`, []byteSpan{{0, 100}}},
		{"bytes=0-90,0-90", "", []byteSpan{{0, 100}}},
	} {
		t.Run(tc.header+" "+tc.ifRange, func(t *testing.T) {
			f := new(rangedFilm)
			r := httptest.NewRequest(http.MethodGet, "/", nil)
			r.Header.Set("Range", tc.header)
			if tc.ifRange != "" {
				r.Header.Set("If-Range", tc.ifRange)
			}
			w := httptest.NewRecorder()
			w.Header().Set("Content-Type", typeOf(f.name()))
			serveStored(w, r, &item{name: f.name(), size: 100, parts: []part{{src: f, size: 100}}})
			if !slices.Equal(f.asked, tc.want) {
				t.Errorf("downloaded %v, want %v; status %d", f.asked, tc.want, w.Code)
			}
		})
	}
}
