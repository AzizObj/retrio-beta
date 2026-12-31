// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package noir

import (
	"context"
	"fmt"
	"net"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestViewerLeavesWithATorrentStillWaiting(t *testing.T) {
	data := t.TempDir()
	before := runtime.NumGoroutine()
	for i := range 10 {
		address, end := startTestIn(t, data, 0)
		host := strings.TrimPrefix(address, "http://")
		waiting, err := net.Dial("tcp", host)
		if err != nil {
			t.Fatal(err)
		}
		defer waiting.Close()
		target := "/" + testHash + "/0"
		if _, err := fmt.Fprintf(waiting, "GET %s HTTP/1.1\r\nHost: %s\r\n\r\n", keyPrefix+keyFor(testToken, target)+target, host); err != nil {
			t.Fatal(err)
		}
		until := time.Now().Add(3 * time.Second)
		for {
			if _, body := get(t, address+"/stats.json", testToken); strings.Contains(body, strings.ToLower(testHash)) {
				break
			}
			if time.Now().After(until) {
				t.Fatal("torrent did not start")
			}
			time.Sleep(time.Millisecond)
		}
		half, err := net.Dial("tcp", host)
		if err != nil {
			t.Fatal(err)
		}
		defer half.Close()
		if _, err := fmt.Fprintf(half, "POST /settings HTTP/1.1\r\nHost: %s\r\nOrigin: %s\r\n%s: %s\r\nContent-Length: 500\r\n\r\n{", host, testOrigin, tokenHeader, testToken); err != nil {
			t.Fatal(err)
		}
		start := time.Now()
		if err := end(); err != nil {
			t.Fatal(err)
		}
		if took := time.Since(start); took > 1500*time.Millisecond {
			t.Fatalf("stop %d took %v", i, took)
		}
		half.Close()
		waiting.Close()
		if conn, err := net.DialTimeout("tcp", host, 50*time.Millisecond); err == nil {
			conn.Close()
			t.Fatal("listener remains open")
		}
	}
	until := time.Now().Add(time.Second)
	for runtime.NumGoroutine() > before+3 && time.Now().Before(until) {
		time.Sleep(10 * time.Millisecond)
	}
	if now := runtime.NumGoroutine(); now > before+3 {
		buf := make([]byte, 256<<10)
		n := runtime.Stack(buf, true)
		t.Fatalf("goroutines before %d after %d\n%s", before, now, buf[:n])
	}
}

func TestReadyCallbackStopsWithAPanic(t *testing.T) {
	var address string
	func() {
		defer func() {
			if recover() == nil {
				t.Error("expected panic")
			}
		}()
		_ = Run(context.Background(), Config{Token: testToken, Origin: testOrigin, Data: t.TempDir(), alone: true}, func(a string) { address = a; panic("app callback") })
	}()
	if address == "" {
		t.Fatal("did not start")
	}
	if c, err := net.DialTimeout("tcp", strings.TrimPrefix(address, "http://"), 50*time.Millisecond); err == nil {
		c.Close()
		t.Fatal("still listening")
	}
}
