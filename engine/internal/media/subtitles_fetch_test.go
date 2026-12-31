// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package media

import (
	"context"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/api"
	"github.com/rivulet-kodi/rivulet-engine/internal/netguard"
	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

func TestViewerLeavingCancelsSubtitleDownload(t *testing.T) {
	for _, route := range []string{"/subtitles.vtt?from=", "/subtitlesTracks?subsUrl=", "/opensubHash?videoUrl="} {
		t.Run(route, func(t *testing.T) { testLeavingCancelsSubtitleDownload(t, route) })
	}
}

func testLeavingCancelsSubtitleDownload(t *testing.T, route string) {
	t.Helper()
	started, ended := make(chan struct{}), make(chan struct{})
	stop := make(chan struct{})
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if route == "/opensubHash?videoUrl=" {
			w.Header().Set("Content-Length", "65536")
			if r.Method == http.MethodHead {
				return
			}
			w.Header().Set("Content-Range", "bytes 0-65535/65536")
			w.WriteHeader(http.StatusPartialContent)
		} else {
			w.WriteHeader(http.StatusOK)
		}
		w.(http.Flusher).Flush()
		close(started)
		select {
		case <-r.Context().Done():
			close(ended)
		case <-stop:
		}
	}))
	defer source.Close()
	defer close(stop)

	p := &prober{baseURLLocal: source.URL}
	handler := api.New(nil, nil, p, types.Config{})
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	request := httptest.NewRequestWithContext(ctx, http.MethodGet, route+url.QueryEscape(source.URL+testSelfPath), nil)
	request.Host = "127.0.0.1"
	response := httptest.NewRecorder()
	done := make(chan struct{})
	go func() {
		handler.ServeHTTP(response, request)
		close(done)
	}()
	select {
	case <-started:
	case <-done:
		t.Fatalf("download ended before cancellation: %d %s", response.Code, response.Body)
	case <-ctx.Done():
		t.Fatal("download never started")
	}
	cancel()
	select {
	case <-done:
		if response.Code < http.StatusBadRequest || !strings.Contains(response.Body.String(), "context canceled") {
			t.Errorf("canceled conversion returned %d %s", response.Code, response.Body)
		}
	case <-time.After(time.Second):
		t.Fatal("conversion is still downloading")
	}
	select {
	case <-ended:
	case <-time.After(time.Second):
		t.Fatal("the upstream request is still open")
	}
}

func TestMediaFailuresKeepTheSourceAddressPrivate(t *testing.T) {
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Has("redirect") {
			http.Redirect(w, r, "http://localhost/private?account=example-credential", http.StatusFound)
			return
		}
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer source.Close()
	p := &prober{baseURLLocal: source.URL}
	for _, raw := range []string{
		"http://127.0.0.2/private?account=example-credential",
		"http://[invalid/private?account=example-credential",
		source.URL + "/example-credential",
		source.URL + testSelfPath + "?account=example-credential",
		source.URL + testSelfPath + "?redirect&account=example-credential",
	} {
		_, hashErr := p.OpenSubHash(raw)
		subErr := p.WriteSubtitles(io.Discard, raw, "vtt", 0)
		for _, err := range []error{hashErr, subErr} {
			if err == nil || strings.Contains(err.Error(), "example-credential") || strings.Contains(err.Error(), "localhost") || strings.Contains(err.Error(), "127.0.0.") {
				t.Errorf("media failure should describe the reason without the address: %v", err)
			}
		}
	}
}

func TestPublicSubtitleAndHashRedirectsStayOffLoopback(t *testing.T) {
	var visits atomic.Int32
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/private" {
			visits.Add(1)
			w.WriteHeader(http.StatusNoContent)
			return
		}
		_, port, _ := net.SplitHostPort(r.Host)
		http.Redirect(w, r, "http://localhost:"+port+"/private?account=example-credential", http.StatusFound)
	}))
	defer source.Close()
	const initialHost = "93.184.216.34"
	_, port, err := net.SplitHostPort(source.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	publicAddress := net.JoinHostPort(initialHost, port)
	guarded := &net.Dialer{Control: netguard.DialControl(true)}
	transport := &http.Transport{
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			if addr == publicAddress {
				return (&net.Dialer{}).DialContext(ctx, network, source.Listener.Addr().String())
			}
			return guarded.DialContext(ctx, network, addr)
		},
	}
	original := openSubClient.Transport
	openSubClient.Transport = transport
	t.Cleanup(func() {
		transport.CloseIdleConnections()
		openSubClient.Transport = original
	})
	p := &prober{}
	raw := "http://" + publicAddress + "/source"
	_, hashErr := p.OpenSubHash(raw)
	subErr := p.WriteSubtitles(io.Discard, raw, "vtt", 0)
	for _, err := range []error{hashErr, subErr} {
		if err == nil || strings.Contains(err.Error(), "example-credential") || strings.Contains(err.Error(), "localhost") {
			t.Errorf("redirect error = %v", err)
		}
	}
	if n := visits.Load(); n != 0 {
		t.Errorf("the home server received %d requests", n)
	}
}
