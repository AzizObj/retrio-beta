// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

//go:build lab

package noir

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/link"
	"github.com/rivulet-kodi/rivulet-engine/internal/saved"
)

func TestViewerLeavesWhileWatchingAndSaving(t *testing.T) {
	const size = 8 << 20
	piece := bytes.Repeat([]byte{7}, 128<<10)
	for range 5 {
		data := t.TempDir()
		started, ended := make(chan struct{}), make(chan struct{})
		release := make(chan struct{})
		source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/torrent" {
				close(started)
				defer close(ended)
			} else {
				w.Header().Set("Content-Type", "video/mp4")
				w.Header().Set("Content-Length", fmt.Sprint(size))
				w.Header().Set("Content-Range", fmt.Sprintf("bytes 0-%d/%d", size-1, size))
				w.WriteHeader(http.StatusPartialContent)
				_, _ = w.Write(piece)
				w.(http.Flusher).Flush()
			}
			select {
			case <-release:
			case <-r.Context().Done():
			}
		}))
		t.Cleanup(source.Close)
		t.Cleanup(func() { close(release) })
		address, end := startTestIn(t, data, 0)
		post := func(path, body string) (*http.Response, error) {
			r, _ := http.NewRequestWithContext(t.Context(), "POST", address+path, strings.NewReader(body))
			r.Header.Set("Origin", testOrigin)
			r.Header.Set(tokenHeader, testToken)
			return http.DefaultClient.Do(r)
		}
		added, err := post("/saved/add", `{"owner":"test","about":{},"link":"`+source.URL+`/saved"}`)
		if err != nil {
			t.Fatal(err)
		}
		var film saved.Film
		err = json.NewDecoder(added.Body).Decode(&film)
		added.Body.Close()
		if err != nil || film.ID == "" {
			t.Fatal("could not add film", err)
		}
		folder := filepath.Join(data, "saved", film.ID)
		part := filepath.Join(folder, "film.part")
		until := time.Now().Add(3 * time.Second)
		for {
			if st, err := os.Stat(part); err == nil && st.Size() == int64(len(piece)) {
				break
			}
			if time.Now().After(until) {
				t.Fatal("film never reached disk")
			}
			time.Sleep(time.Millisecond)
		}
		target := link.Path(source.URL + "/play")
		player := http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		playing, err := player.Get(address + keyPrefix + keyFor(testToken, target) + target)
		if err != nil {
			t.Fatal(err)
		}
		defer playing.Body.Close()
		if _, err := io.ReadFull(playing.Body, make([]byte, 1024)); err != nil {
			t.Fatal("reading film", playing.Status, err)
		}
		go func() {
			if res, err := post("/create", `{"from":"`+source.URL+`/torrent"}`); err == nil {
				res.Body.Close()
			}
		}()
		select {
		case <-started:
		case <-time.After(3 * time.Second):
			t.Fatal("no torrent request")
		}
		if err := end(); err != nil {
			t.Fatal(err)
		}
		playing.Body.Close()
		select {
		case <-ended:
		case <-time.After(time.Second):
			t.Fatal("still fetching torrent")
		}
		source.Close()
		got, err := os.ReadFile(part)
		if err != nil || !bytes.Equal(got, piece) {
			t.Fatal("partial film damaged", err)
		}
		record, err := os.ReadFile(filepath.Join(folder, "item.json"))
		if err != nil || json.Unmarshal(record, &film) != nil || film.State != saved.Waiting {
			t.Fatal("cannot resume", err)
		}
	}
}
