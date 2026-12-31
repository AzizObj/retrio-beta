// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

func TestBaseURLUsesPublicURL(t *testing.T) {
	s := &server{cfg: types.Config{HTTPPort: 11470, PublicURL: "https://stremio.example.com"}}
	if got := s.baseURL(nil); got != "https://stremio.example.com" {
		t.Errorf("baseURL = %q; want %q", got, "https://stremio.example.com")
	}
}

// TestSettingsBaseURLUsesPublicURL is the handler-level check that
// RIVULET_PUBLIC_URL also drives the /settings baseUrl (not only the landing
// redirect).
func TestSettingsBaseURLUsesPublicURL(t *testing.T) {
	h := newHandlerWithCfg(t, func(c *types.Config) {
		c.HTTPPort = 11470
		c.PublicURL = "https://stremio.example.com"
	})
	rec := serve(t, h, http.MethodGet, "/settings", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("/settings = %d; want 200", rec.Code)
	}
	if got := decodeJSON(t, rec.Body.Bytes())["baseUrl"]; got != "https://stremio.example.com" {
		t.Errorf("/settings baseUrl = %v; want the public URL", got)
	}
}

func prefixedReq(target, peer, prefix string) *http.Request {
	req := httptest.NewRequest(http.MethodGet, target, nil)
	req.RemoteAddr = peer
	req.Header.Set("X-Forwarded-Proto", "https")
	req.Header.Set("X-Forwarded-Host", "media.example.com")
	if prefix != "" {
		req.Header.Set("X-Forwarded-Prefix", prefix)
	}
	return req
}

// TestPathPrefixInGeneratedURLs: behind a reverse proxy that mounts the server
// under a path, the /settings baseUrl carries the prefix;
// RIVULET_PUBLIC_URL (which may itself include one) wins verbatim.
func TestPathPrefixInGeneratedURLs(t *testing.T) {
	cfg := types.Config{HTTPPort: 11470}
	s := &server{cfg: cfg}

	if got := s.baseURL(prefixedReq("/settings", "127.0.0.1:9", "/stremio/")); got != "https://media.example.com/stremio" {
		t.Errorf("baseURL = %q; want prefixed proxy base", got)
	}
	if got := s.baseURL(prefixedReq("/settings", "203.0.113.5:9", "/stremio")); strings.Contains(got, "stremio") || strings.Contains(got, "media.example.com") {
		t.Errorf("baseURL from a public peer honoured forwarded headers: %q", got)
	}

	pub := &server{cfg: types.Config{PublicURL: "https://stremio.example.com/sub", HTTPPort: 11470}}
	if got := pub.baseURL(prefixedReq("/settings", "127.0.0.1:9", "/ignored")); got != "https://stremio.example.com/sub" {
		t.Errorf("baseURL = %q; want PublicURL with its own prefix verbatim", got)
	}
}
