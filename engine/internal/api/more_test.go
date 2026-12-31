// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

// Package api — third batch of tests covering manifest routes, addon handlers,
// YouTube handler, archive helpers, and more.
package api

import (
	"archive/zip"
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	lzstring "github.com/daku10/go-lz-string"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

// ─── handler with localAddonEnabled=true ─────────────────────────────────────

func localAddonHandler(t *testing.T) http.Handler {
	t.Helper()
	ss := &fakeSS{vals: map[string]any{"localAddonEnabled": true}}
	cfg := types.Config{HTTPPort: 11470, AllowedHosts: "example.com"}
	return New(newFakeEM(), ss, &fakeProber{}, cfg)
}

// ─────────────────────────────────────────────────────────────────────────────
// Manifest and addon routes
// ─────────────────────────────────────────────────────────────────────────────

// ─── /local-addon ─────────────────────────────────────────────────────────────

func TestHandlerLocalAddonManifest(t *testing.T) {
	h := localAddonHandler(t)
	rec := serve(t, h, http.MethodGet, "/local-addon/manifest.json", nil)
	if rec.Code != http.StatusOK {
		t.Errorf("status = %d; want 200", rec.Code)
	}
	m := decodeJSON(t, rec.Body.Bytes())
	if id, _ := m["id"].(string); id != "community.rivulet-engine.local" {
		t.Errorf("local addon manifest id = %q; want community.rivulet-engine.local", id)
	}
}

func TestHandlerLocalAddonCatalog_Empty(t *testing.T) {
	h := localAddonHandler(t)
	rec := serve(t, h, http.MethodGet, "/local-addon/catalog/movie/top.json", nil)
	if rec.Code != http.StatusOK {
		t.Errorf("status = %d; want 200", rec.Code)
	}
	m := decodeJSON(t, rec.Body.Bytes())
	if _, ok := m["metas"].([]any); !ok {
		t.Errorf("catalog missing metas array; got %v", m)
	}
}

func TestHandlerLocalAddonMeta_Unknown(t *testing.T) {
	h := localAddonHandler(t)
	rec := serve(t, h, http.MethodGet, "/local-addon/meta/movie/local:abc123.json", nil)
	if rec.Code != http.StatusOK {
		t.Errorf("status = %d; want 200", rec.Code)
	}
	m := decodeJSON(t, rec.Body.Bytes())
	if _, ok := m["meta"]; !ok {
		t.Errorf("local addon meta missing meta key; got %v", m)
	}
}

func TestHandlerLocalAddonStream_Unknown(t *testing.T) {
	h := localAddonHandler(t)
	rec := serve(t, h, http.MethodGet, "/local-addon/stream/movie/local:abc123.json", nil)
	if rec.Code != http.StatusOK {
		t.Errorf("status = %d; want 200", rec.Code)
	}
	m := decodeJSON(t, rec.Body.Bytes())
	if _, ok := m["streams"]; !ok {
		t.Errorf("local addon stream missing streams key; got %v", m)
	}
}

func TestHandlerLocalAddonDisabled_Returns404(t *testing.T) {
	h := newHandler(t) // localAddonEnabled not set → false
	rec := serve(t, h, http.MethodGet, "/local-addon/manifest.json", nil)
	if rec.Code != http.StatusNotFound {
		t.Errorf("status = %d; want 404 (addon disabled)", rec.Code)
	}
}

// ─── YouTube handler ──────────────────────────────────────────────────────────

func TestHandlerYT_InvalidID(t *testing.T) {
	h := newHandler(t)
	// '@' not in ytIDRe → 400
	rec := serve(t, h, http.MethodGet, "/yt/invalid@id", nil)
	if rec.Code != http.StatusBadRequest {
		t.Errorf("GET /yt/invalid@id status = %d; want 400", rec.Code)
	}
}

func TestHandlerYT_ValidIDNoYtdlp(t *testing.T) {
	withoutYtDlp(t)
	h := newHandler(t)
	rec := serve(t, h, http.MethodGet, "/yt/dQw4w9WgXcQ", nil)
	if rec.Code != http.StatusNotImplemented {
		t.Errorf("status = %d; want 501 (yt-dlp not found)", rec.Code)
	}
}

// ─── NZB create (with httptest NZB server) ────────────────────────────────────

const minimalNZBXML = `<?xml version="1.0" encoding="UTF-8"?>
<nzb xmlns="http://www.newzbin.com/DTD/2003/nzb">
  <file subject="&quot;video.mkv&quot; yEnc" poster="test@test.com">
    <segments>
      <segment bytes="1024" number="1">abc123@usenet.example.com</segment>
    </segments>
  </file>
</nzb>`

func TestHandlerNZBCreate_Success(t *testing.T) {
	t.Setenv("RIVULET_ARCHIVE_ALLOW_PRIVATE", "1") // exercises nzbCreate itself, not the SSRF guard
	nzbSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/x-nzb")
		_, _ = w.Write([]byte(minimalNZBXML))
	}))
	defer nzbSrv.Close()

	h := newHandler(t)
	body := fmt.Sprintf(`{"servers":["nntp://news.example.com"],"nzbUrl":"%s/test.nzb"}`, nzbSrv.URL)
	req := httptest.NewRequest(http.MethodPost, "/nzb/create", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("POST /nzb/create status = %d; body = %s", rec.Code, rec.Body.String())
	}
	m := decodeJSON(t, rec.Body.Bytes())
	if _, ok := m["key"].(string); !ok {
		t.Errorf("nzb create response missing key: %v", m)
	}
}

// ─── NZB create via GET + lz (stremio-core direct-stream contract) ────────────
//
// stremio-core's Stream::convert() emits NZB stream URLs as
// GET /nzb/create?lz=<lz-string(JSON{nzbUrl|nzbUrls, servers}) — the player
// issues a bare GET and expects a redirect straight to the playable stream,
// mirroring archive.go/ftp.go's GET+lz direct-play contract.

func TestHandlerNZBCreate_GetLzRedirect(t *testing.T) {
	t.Setenv("RIVULET_ARCHIVE_ALLOW_PRIVATE", "1") // exercises nzbCreate itself, not the SSRF guard
	nzbSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/x-nzb")
		_, _ = w.Write([]byte(minimalNZBXML))
	}))
	defer nzbSrv.Close()

	payload := fmt.Sprintf(`{"nzbUrl":"%s/test.nzb","servers":["nntp://news.example.com"]}`, nzbSrv.URL)
	compressed, err := lzstring.CompressToEncodedURIComponent(payload)
	if err != nil {
		t.Fatalf("lz compress failed: %v", err)
	}

	h := newHandler(t)
	req := httptest.NewRequest(http.MethodGet, "/nzb/create?lz="+url.QueryEscape(compressed), nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusTemporaryRedirect {
		t.Fatalf("GET /nzb/create?lz=... status = %d; want %d; body = %s",
			rec.Code, http.StatusTemporaryRedirect, rec.Body.String())
	}

	const prefix = "/nzb/stream/"
	loc := rec.Header().Get("Location")
	if !strings.HasPrefix(loc, prefix) {
		t.Fatalf("Location = %q; want prefix %q", loc, prefix)
	}
	if key := strings.TrimPrefix(loc, prefix); key == "" {
		t.Fatalf("Location = %q; want non-empty session key after %q", loc, prefix)
	}

	// The session must already exist: GETting the redirect target must not
	// 404. The NNTP fetch itself is offline here, so any non-404 outcome
	// (200/206 on a lucky cache hit, or a 4xx/5xx from the failed fetch)
	// is acceptable — only "session not found" is a contract violation.
	streamRec := serve(t, h, http.MethodGet, loc, nil)
	if streamRec.Code == http.StatusNotFound {
		t.Errorf("GET %s status = 404; want session to exist after create", loc)
	}
}

func TestHandlerNZBCreate_GetWithoutLz501(t *testing.T) {
	h := newHandler(t)
	rec := serve(t, h, http.MethodGet, "/nzb/create", nil)
	if rec.Code != http.StatusNotImplemented {
		t.Errorf("GET /nzb/create status = %d; want %d; body = %s",
			rec.Code, http.StatusNotImplemented, rec.Body.String())
	}
}

// ─── Archive create (zip) with httptest server ────────────────────────────────

func buildTestZip(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	fw, err := zw.Create("video.mkv")
	if err != nil {
		t.Fatalf("zip.Create: %v", err)
	}
	_, _ = fw.Write([]byte("fake video content for testing purposes"))
	if err := zw.Close(); err != nil {
		t.Fatalf("zip.Close: %v", err)
	}
	return buf.Bytes()
}

func TestHandlerArchiveCreate_ZipSuccess(t *testing.T) {
	t.Setenv("RIVULET_ARCHIVE_ALLOW_PRIVATE", "1") // exercises archiveHandleCreate itself, not the SSRF guard
	zipData := buildTestZip(t)
	zipSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/zip")
		_, _ = w.Write(zipData)
	}))
	defer zipSrv.Close()

	h := newHandler(t)
	body := fmt.Sprintf(`{"url":"%s/test.zip"}`, zipSrv.URL)
	req := httptest.NewRequest(http.MethodPost, "/zip/create", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("POST /zip/create status = %d; body = %s", rec.Code, rec.Body.String())
	}
	m := decodeJSON(t, rec.Body.Bytes())
	if _, ok := m["key"].(string); !ok {
		t.Errorf("archive create missing key: %v", m)
	}
}

func TestHandlerArchiveCreate_KeyCollisionRemovesOldTempArchive(t *testing.T) {
	t.Setenv("RIVULET_ARCHIVE_ALLOW_PRIVATE", "1") // exercises archiveHandleCreate itself, not the SSRF guard
	zipData := buildTestZip(t)
	zipSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/zip")
		_, _ = w.Write(zipData)
	}))
	defer zipSrv.Close()

	h := newHandler(t)
	const key = "collide-key"
	body := fmt.Sprintf(`{"url":"%s/test.zip"}`, zipSrv.URL)

	req1 := httptest.NewRequest(http.MethodPost, "/zip/create/"+key, strings.NewReader(body))
	req1.Header.Set("Content-Type", "application/json")
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusOK {
		t.Fatalf("first POST /zip/create/%s status = %d; body = %s", key, rec1.Code, rec1.Body.String())
	}

	archiveSessionsMu.Lock()
	oldSess, ok := archiveSessions[key]
	archiveSessionsMu.Unlock()
	if !ok {
		t.Fatal("expected session to be registered under caller-supplied key")
	}
	oldArchivePath := oldSess.archivePath
	if !oldSess.isTempArch || oldArchivePath == "" {
		t.Fatalf("expected first session to own a temp-downloaded archive; isTempArch=%v path=%q",
			oldSess.isTempArch, oldArchivePath)
	}
	if _, err := os.Stat(oldArchivePath); err != nil {
		t.Fatalf("expected old archive to exist before overwrite: %v", err)
	}

	// A different payload replaces the session (an identical one would reuse it).
	body2 := fmt.Sprintf(`{"url":"%s/test.zip","fileIdx":0}`, zipSrv.URL)
	req2 := httptest.NewRequest(http.MethodPost, "/zip/create/"+key, strings.NewReader(body2))
	req2.Header.Set("Content-Type", "application/json")
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("second POST /zip/create/%s status = %d; body = %s", key, rec2.Code, rec2.Body.String())
	}

	deadline := time.Now().Add(2 * time.Second)
	for {
		if _, err := os.Stat(oldArchivePath); os.IsNotExist(err) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("old temp archive %q still exists after key-collision cleanup", oldArchivePath)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// ─── FTP DLNA headers ────────────────────────────────────────────────────────

func TestFtpDLNAHeaders(t *testing.T) {
	rec := httptest.NewRecorder()
	ftpDLNAHeaders(rec.Header())
	if v := rec.Header().Get("transferMode.dlna.org"); v != "Streaming" {
		t.Errorf("transferMode.dlna.org = %q; want Streaming", v)
	}
	if v := rec.Header().Get("contentFeatures.dlna.org"); !strings.Contains(v, "DLNA.ORG_OP=01") {
		t.Errorf("contentFeatures.dlna.org = %q; want DLNA.ORG_OP=01", v)
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// castingParams + castingCommand
// ─────────────────────────────────────────────────────────────────────────────

func TestCastingParams_GET(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/casting/dev/player?command=play&source=http://x", nil)
	params := castingParams(req)
	if params.Get("command") != "play" {
		t.Errorf("command = %q; want play", params.Get("command"))
	}
}

func TestCastingParams_POST(t *testing.T) {
	body := strings.NewReader("command=seek&time=30")
	req := httptest.NewRequest(http.MethodPost, "/casting/dev/player", body)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	params := castingParams(req)
	if params.Get("command") != "seek" {
		t.Errorf("command = %q; want seek", params.Get("command"))
	}
}

func TestCastingParams_JSONBody(t *testing.T) {
	body := strings.NewReader(`{"source":"http://x/stream","time":120}`)
	req := httptest.NewRequest(http.MethodPost, "/casting/dev/player", body)
	req.Header.Set("Content-Type", "application/json")
	params := castingParams(req)
	if got := params.Get("source"); got != "http://x/stream" {
		t.Errorf("source = %q; want http://x/stream", got)
	}
	if got := params.Get("time"); got != "120" {
		t.Errorf("time = %q; want 120 (u64 preserved verbatim)", got)
	}
	if cmd := castingCommand([]string{"casting", "dev", "player"}, params); cmd != "load" {
		t.Errorf("castingCommand = %q; want load (inferred from source)", cmd)
	}
}

func TestCastingParams_JSONBody_OversizedRejected(t *testing.T) {
	// Body exceeds the 1<<20 LimitReader cap; decode must fail (not hang or
	// buffer the whole body), and castingParams must return cleanly with no
	// fields extracted from the truncated JSON.
	pad := strings.Repeat("a", (1<<20)+1024)
	body := strings.NewReader(`{"source":"http://x/stream","pad":"` + pad + `"}`)
	req := httptest.NewRequest(http.MethodPost, "/casting/dev/player", body)
	req.Header.Set("Content-Type", "application/json")
	params := castingParams(req)
	if got := params.Get("source"); got != "" {
		t.Errorf("source = %q; want empty (decode past 1MiB limit should fail)", got)
	}
}

func TestCastingCommand(t *testing.T) {
	tests := []struct {
		name   string
		seg    []string
		params url.Values
		want   string
	}{
		{"from path suffix", []string{"casting", "id", "player", "play"}, url.Values{}, "play"},
		{"from command param", []string{"casting", "id", "player"}, url.Values{"command": {"PAUSE"}}, "pause"},
		{"infer from source", []string{"casting", "id", "player"}, url.Values{"source": {"http://x"}}, "load"},
		{"infer from stop", []string{"casting", "id", "player"}, url.Values{"stop": {"1"}}, "stop"},
		{"infer from paused", []string{"casting", "id", "player"}, url.Values{"paused": {"true"}}, "pause"},
		{"infer from time", []string{"casting", "id", "player"}, url.Values{"time": {"120"}}, "seek"},
		{"default → status", []string{"casting", "id", "player"}, url.Values{}, "status"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := castingCommand(tc.seg, tc.params)
			if got != tc.want {
				t.Errorf("castingCommand = %q; want %q", got, tc.want)
			}
		})
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// localaddon pure helper tests
// ─────────────────────────────────────────────────────────────────────────────

func TestParseFilenameToMeta(t *testing.T) {
	tests := []struct {
		stem      string
		wantName  string
		wantCtype string
		wantYear  int
	}{
		{"The Dark Knight 2008 1080p BluRay", "The Dark Knight", "movie", 2008},
		{"Breaking Bad S01E05 720p", "Breaking Bad", "series", 0},
		{"random file with no info", "", "other", 0},
		{"Inception.2010.1080p", "Inception", "movie", 2010},
	}
	for _, tc := range tests {
		t.Run(tc.stem, func(t *testing.T) {
			got := parseFilenameToMeta(tc.stem)
			if got.name == "" {
				t.Errorf("name = empty; want non-empty for %q", tc.stem)
			}
			if tc.wantName != "" && got.name != tc.wantName {
				t.Errorf("name = %q; want %q", got.name, tc.wantName)
			}
			if tc.wantCtype != "" && got.ctype != tc.wantCtype {
				t.Errorf("ctype = %q; want %q", got.ctype, tc.wantCtype)
			}
			if tc.wantYear != 0 && got.year != tc.wantYear {
				t.Errorf("year = %d; want %d", got.year, tc.wantYear)
			}
		})
	}
}

func TestLocalID_Deterministic(t *testing.T) {
	h1 := localID("/path/to/video.mkv")
	h2 := localID("/path/to/video.mkv")
	if h1 != h2 {
		t.Error("localID is not deterministic")
	}
	h3 := localID("/path/to/other.mkv")
	if h1 == h3 {
		t.Error("localID collision for different paths")
	}
	if len(h1) != 16 {
		t.Errorf("localID length = %d; want 16", len(h1))
	}
}

func TestFileURL(t *testing.T) {
	tests := []struct {
		in   string
		want string
	}{
		{"/home/user/video.mkv", "file:///home/user/video.mkv"},
		{"/path/with spaces/video.mkv", "file:///path/with%20spaces/video.mkv"},
	}
	for _, tc := range tests {
		t.Run(tc.in, func(t *testing.T) {
			got := fileURL(tc.in)
			if got != tc.want {
				t.Errorf("fileURL(%q) = %q; want %q", tc.in, got, tc.want)
			}
		})
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// Archive stream with unknown session → 404
// ─────────────────────────────────────────────────────────────────────────────

func TestHandlerArchiveStream_UnknownSession404(t *testing.T) {
	h := newHandler(t)
	rec := serve(t, h, http.MethodGet, "/zip/stream/nosuchsession/video.mkv", nil)
	if rec.Code != http.StatusNotFound {
		t.Errorf("status = %d; want 404 for unknown session", rec.Code)
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// Additional handler error paths
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// decodePEMField edge cases
// ─────────────────────────────────────────────────────────────────────────────
