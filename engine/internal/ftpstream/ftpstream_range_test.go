// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package ftpstream

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// TestOpenHTTPRangeIgnored verifies that when the upstream ignores Range and
// replies 200 with the full body, the returned reader is still positioned at
// the requested offset.
func TestOpenHTTPRangeIgnored(t *testing.T) {
	t.Setenv("RIVULET_FTP_ALLOW_PRIVATE", "1")
	content := []byte("0123456789ABCDEFGHIJ")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(content)
	}))
	defer srv.Close()

	rc, size, err := openHTTP(t.Context(), srv.URL, 5)
	if err != nil {
		t.Fatalf("openHTTP: %v", err)
	}
	defer func() { _ = rc.Close() }()
	got, _ := io.ReadAll(rc)
	if string(got) != string(content[5:]) {
		t.Errorf("body = %q, want %q", got, content[5:])
	}
	if size != int64(len(content)) {
		t.Errorf("size = %d, want %d", size, len(content))
	}
}

// TestOpenHTTPRangeIgnoredPastEnd verifies an offset beyond a Range-ignoring
// upstream's body maps to ErrRangeNotSatisfiable.
func TestOpenHTTPRangeIgnoredPastEnd(t *testing.T) {
	t.Setenv("RIVULET_FTP_ALLOW_PRIVATE", "1")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.(http.Flusher).Flush() // chunked: no Content-Length
		_, _ = w.Write([]byte("short"))
	}))
	defer srv.Close()
	_, _, err := openHTTP(t.Context(), srv.URL, 100)
	if !errors.Is(err, ErrRangeNotSatisfiable) {
		t.Fatalf("err = %v, want ErrRangeNotSatisfiable", err)
	}
}

// TestOpenHTTP416 verifies an upstream 416 maps to ErrRangeNotSatisfiable.
func TestOpenHTTP416(t *testing.T) {
	t.Setenv("RIVULET_FTP_ALLOW_PRIVATE", "1")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
	}))
	defer srv.Close()
	_, _, err := openHTTP(t.Context(), srv.URL, 10)
	if !errors.Is(err, ErrRangeNotSatisfiable) {
		t.Fatalf("err = %v, want ErrRangeNotSatisfiable", err)
	}
}

// TestOpenHTTPAnotherPart verifies that a part which wasn't asked for isn't taken for the right one.
func TestOpenHTTPAnotherPart(t *testing.T) {
	t.Setenv("RIVULET_FTP_ALLOW_PRIVATE", "1")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Range", "bytes 0-9/20")
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write([]byte("0123456789"))
	}))
	defer srv.Close()
	if _, _, err := openHTTP(t.Context(), srv.URL, 5); err == nil {
		t.Error("the first bytes are played as the sixth and following")
	}
}

func TestViewerRejectsAShortOrReversedHTTPRange(t *testing.T) {
	t.Setenv("RIVULET_FTP_ALLOW_PRIVATE", "1")
	for _, span := range []string{"bytes 5-6/20", "bytes 5-4/20", "bytes 5-19/20"} {
		t.Run(span, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Range", span)
				w.Header().Set("Content-Length", "2")
				w.WriteHeader(http.StatusPartialContent)
				_, _ = w.Write([]byte("56"))
			}))
			defer srv.Close()
			rc, _, err := openHTTP(t.Context(), srv.URL, 5)
			if rc != nil {
				_ = rc.Close()
			}
			if err == nil {
				t.Error("the partial response was accepted")
			}
		})
	}
}

func TestViewerSeesAnEmptyHTTPFile(t *testing.T) {
	t.Setenv("RIVULET_FTP_ALLOW_PRIVATE", "1")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Length", "0")
	}))
	defer srv.Close()
	rc, size, err := openHTTP(t.Context(), srv.URL, 0)
	if rc != nil {
		_ = rc.Close()
	}
	if err != nil || size != 0 {
		t.Errorf("empty file: size %d, error %v", size, err)
	}
}

// TestOpenHTTPKeepsTheAddressToItself verifies that the server a link leads to doesn't hear of the link,
// which can hold a key, and that no reason holds it either.
func TestOpenHTTPKeepsTheAddressToItself(t *testing.T) {
	t.Setenv("RIVULET_FTP_ALLOW_PRIVATE", "1")
	var referer string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/first" {
			http.Redirect(w, r, "/second", http.StatusFound)
			return
		}
		referer = r.Referer()
		_, _ = w.Write([]byte("a film"))
	}))
	defer srv.Close()
	rc, _, err := openHTTP(t.Context(), srv.URL+"/first?key=hunter2", 0)
	if err != nil {
		t.Fatal(err)
	}
	_ = rc.Close()
	if referer != "" {
		t.Errorf("the second server hears %q", referer)
	}
	for _, address := range []string{"http://a.example/%zz?key=hunter2", "http://me:hunter2@[broken/x", "ftp://me:hunter2@[broken/x"} {
		if _, _, err := Open(t.Context(), address, 0); err == nil || strings.Contains(err.Error(), "hunter2") {
			t.Errorf("%v", err)
		}
	}
	if p, err := parseFTPURL("ftp://[2001:db8::1]/film.mkv"); err != nil || p.addr != "[2001:db8::1]:21" {
		t.Errorf("%+v, %v", p, err)
	}
}
