// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package noir

import (
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	lzstring "github.com/daku10/go-lz-string"
)

func TestStrangerCannotOpenRoutesOverTheListener(t *testing.T) {
	var connections atomic.Int32
	source := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "unexpected request", http.StatusInternalServerError)
	}))
	t.Cleanup(source.Close)
	source.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			connections.Add(1)
		}
	}
	source.Start()
	data := t.TempDir()
	address, _ := startTestIn(t, data, 0)
	targets := map[string]string{
		"proxy":         "/proxy/" + url.Values{"d": {source.URL}}.Encode() + "/film.mkv",
		"create":        "/create?" + url.Values{"from": {source.URL + "/film.torrent"}}.Encode(),
		"opensubHash":   "/opensubHash?" + url.Values{"videoUrl": {source.URL + "/film.mkv"}}.Encode(),
		"subtitles.vtt": "/subtitles.vtt?" + url.Values{"from": {source.URL + "/film.srt"}}.Encode(),
	}
	pack := func(s string) string {
		v, err := lzstring.CompressToEncodedURIComponent(s)
		if err != nil {
			t.Fatal(err)
		}
		return url.Values{"lz": {v}}.Encode()
	}
	for _, kind := range []string{"zip", "rar", "7zip", "tar", "tgz"} {
		targets[kind] = "/" + kind + "/create?" + pack(`{"urls":["`+source.URL+`/film.`+kind+`"]}`)
	}
	targets["nzb"] = "/nzb/create?" + pack(`{"nzbUrl":"`+source.URL+`/film.nzb","servers":["nntp://`+strings.TrimPrefix(source.URL, "http://")+`"]}`)
	targets["ftp"] = "/ftp/film.mkv?" + pack(`{"ftpUrl":"ftp://`+strings.TrimPrefix(source.URL, "http://")+`/film.mkv"}`)
	var paths []string
	for route := range openRoutes {
		path := targets[route]
		if path == "" {
			path = "/" + route
		}
		paths = append(paths, path)
	}
	for _, action := range []string{"create", "stats.json", "0", "-1", "0/stats.json"} {
		paths = append(paths, "/"+testHash+"/"+action)
	}
	for _, kind := range []string{"ftp", "nzb", "zip", "rar", "7zip", "tar", "tgz"} {
		paths = append(paths, "/"+kind+"/stream")
	}
	paths = append(paths, "/ftp/create")

	transport := &http.Transport{}
	t.Cleanup(transport.CloseIdleConnections)
	client := &http.Client{Transport: transport, Timeout: 2 * time.Second}
	for _, path := range paths {
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			for _, auth := range []string{"missing token", "wrong token", "wrong address"} {
				target := path
				if auth == "wrong address" {
					target = keyPrefix + keyFor(testToken, "/"+testHash+"/999") + path
				}
				r, err := http.NewRequestWithContext(t.Context(), method, address+target,
					strings.NewReader(`{"cacheSize":0,"from":"`+source.URL+`/film.torrent"}`))
				if err != nil {
					t.Fatal(err)
				}
				if auth != "wrong address" {
					r.Header.Set("Origin", testOrigin)
				}
				if auth == "wrong token" {
					r.Header.Set(tokenHeader, "wrong-test-token")
				}
				resp, err := client.Do(r)
				if err != nil {
					t.Fatal(err)
				}
				_ = resp.Body.Close()
				if resp.StatusCode != http.StatusForbidden {
					t.Errorf("%s %s with %s: status %d", method, strings.SplitN(path, "?", 2)[0], auth, resp.StatusCode)
				}
			}
		}
	}
	if files, err := os.ReadDir(data); err != nil || len(files) != 0 {
		t.Errorf("engine data after refusals: %v, %v", files, err)
	}
	if n := connections.Load(); n != 0 {
		t.Errorf("source received %d connections", n)
	}
}

func TestNoirRefusesStandaloneMediaPrograms(t *testing.T) {
	address, _ := startTest(t, 0)
	for _, path := range []string{
		"/probe", "/tracks", "/hwaccel-profiler", "/yt/example",
		"/hlsv2/probe", "/hlsv2/sample/master.m3u8", "/" + testHash + "/0/subtitles.vtt",
	} {
		if code, _ := get(t, address+path, testToken); code != http.StatusForbidden {
			t.Errorf("%s returned %d with the app token", path, code)
		}
	}
}
