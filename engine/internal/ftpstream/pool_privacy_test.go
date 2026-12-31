// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package ftpstream

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"strings"
	"sync/atomic"
	"testing"
)

func TestFTPServerCannotPutPasswordInAnError(t *testing.T) {
	const password = "example-password"
	for _, step := range []struct {
		name  string
		login bool
		code  int
	}{
		{"login", true, 530},
		{"pooled transfer", false, 550},
	} {
		t.Run(step.name, func(t *testing.T) {
			t.Setenv("RIVULET_FTP_ALLOW_PRIVATE", "1")
			resetFTPCaches(t)
			fixture := &fakeFTPServer{content: []byte("film")}
			if step.login {
				fixture.passReply = "530 rejected " + password
			}
			srv := newFakeFTPServer(t, fixture)
			address := "ftp://viewer:" + password + "@" + srv.addr() + "/film"
			if !step.login {
				readRange(t, address, 0, 4)
				reply := "550 refused " + password
				fixture.retrReply.Store(&reply)
			}
			_, _, err := Open(t.Context(), address, 0)
			var response *textproto.Error
			if !errors.As(err, &response) || response.Code != step.code {
				t.Fatalf("expected FTP status %d", step.code)
			}
			if strings.Contains(err.Error(), password) || strings.Contains(response.Msg, password) {
				t.Fatal("the password escaped in the FTP error")
			}
			if !step.login && srv.logins.Load() != 1 {
				t.Fatal("the pooled refusal caused a new login")
			}
		})
	}
}

func TestHTTPFallbackDoesNotReuseAConnectionAfterThePolicyChanges(t *testing.T) {
	resetFTPCaches(t)
	var requests atomic.Int32
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		requests.Add(1)
		_, _ = io.WriteString(w, "film")
	}))
	defer site.Close()
	t.Setenv("RIVULET_FTP_ALLOW_PRIVATE", "1")
	r, _, err := Open(t.Context(), site.URL, 0)
	if err != nil {
		t.Fatal(err)
	}
	_, err = io.Copy(io.Discard, r)
	_ = r.Close()
	if err != nil {
		t.Fatal(err)
	}

	t.Setenv("RIVULET_FTP_ALLOW_PRIVATE", "0")
	// A cached public verdict can outlive the DNS answer that produced it.
	preflightPut(preflightKey{host: "127.0.0.1", blockPrivate: true}, nil)
	r, _, err = Open(t.Context(), site.URL, 0)
	if r != nil {
		_ = r.Close()
	}
	if err == nil || !strings.Contains(err.Error(), "blocked private address") || requests.Load() != 1 {
		t.Fatalf("fallback reached a private address: %d requests, %v", requests.Load(), err)
	}
}
