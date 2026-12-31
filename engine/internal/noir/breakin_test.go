package noir

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// raw sends bytes no client library would send, and returns everything that comes back.
func raw(t *testing.T, address, request string) string {
	t.Helper()
	line, err := net.Dial("tcp", strings.TrimPrefix(address, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	defer line.Close()
	_ = line.SetDeadline(time.Now().Add(3 * time.Second))
	_, _ = io.WriteString(line, request)
	answer, _ := io.ReadAll(line)
	return string(answer)
}

func TestStrangeRequestsOpenNothing(t *testing.T) {
	address, _ := startTest(t, 0)
	host := strings.TrimPrefix(address, "http://")
	page := "Origin: " + testOrigin + "\r\n" + tokenHeader + ": " + testToken + "\r\n"
	end := "Connection: close\r\n\r\n"
	if got := raw(t, address, "GET /settings HTTP/1.1\r\nHost: "+host+"\r\n"+page+end); !strings.HasPrefix(got, "HTTP/1.1 200") {
		t.Fatalf("the page itself: %.60s", got)
	}
	film := "/" + testHash + "/0"
	key := keyPrefix + keyFor(testToken, film)
	refused := regexp.MustCompile(`^HTTP/1\.[01] (400|403|431|505) `)
	for name, request := range map[string]string{
		"no host":                    "GET /settings HTTP/1.1\r\n" + page + end,
		"an old request, no host":    "GET /settings HTTP/1.0\r\n" + page + "\r\n",
		"two hosts":                  "GET /settings HTTP/1.1\r\nHost: " + host + "\r\nHost: evil.example\r\n" + page + end,
		"a dot behind the host":      "GET /settings HTTP/1.1\r\nHost: localhost.:" + strings.Split(host, ":")[1] + "\r\n" + page + end,
		"a user before the host":     "GET /settings HTTP/1.1\r\nHost: a@" + host + "\r\n" + page + end,
		"another host in the target": "GET http://evil.example/settings HTTP/1.1\r\nHost: " + host + "\r\n" + page + end,
		"two origins in a line":      "GET /settings HTTP/1.1\r\nHost: " + host + "\r\nOrigin: " + testOrigin + ", https://evil.example\r\n" + tokenHeader + ": " + testToken + "\r\n" + end,
		"two tokens, wrong first":    "GET /settings HTTP/1.1\r\nHost: " + host + "\r\nOrigin: " + testOrigin + "\r\n" + tokenHeader + ": a\r\n" + tokenHeader + ": " + testToken + "\r\n" + end,
		"another method in a header": "GET /" + testHash + "/remove HTTP/1.1\r\nHost: " + host + "\r\nX-HTTP-Method-Override: POST\r\n" + page + end,
		"a line inside the target":   "GET /heartbeat\r\nX: /settings HTTP/1.1\r\nHost: " + host + "\r\n" + end,
		"a request behind a body":    "POST /heartbeat HTTP/1.1\r\nHost: " + host + "\r\nContent-Length: 4\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\nGET /settings HTTP/1.1\r\nHost: " + host + "\r\n" + end,
		"a tunnel":                   "CONNECT " + host + " HTTP/1.1\r\nHost: " + host + "\r\n" + page + end,
		"another protocol":           "PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n",
		"a key and a whole address":  "GET " + address + key + "/settings HTTP/1.1\r\nHost: " + host + "\r\n" + end,
		"a key and two dots":         "GET " + key + film + "/../../settings HTTP/1.1\r\nHost: " + host + "\r\n" + end,
		"a key with an escape":       "GET /noir_key%3D" + key[len(keyPrefix):] + film + " HTTP/1.1\r\nHost: " + host + "\r\n" + end,
		"a key and a page":           "GET " + key + film + " HTTP/1.1\r\nHost: " + host + "\r\nOrigin: https://evil.example\r\n" + end,
		"a long header":              "GET /settings HTTP/1.1\r\nHost: " + host + "\r\n" + page + "X: " + strings.Repeat("a", 100<<10) + "\r\n" + end,
	} {
		if got := raw(t, address, request); !refused.MatchString(got) {
			t.Errorf("%s: %.90q", name, got)
		}
	}
}

// The app makes a key for any address of this server a stranger's list names, so a key is no reason to
// trust what it opens.
func TestAStrangersAddressWithAKeyStaysOnItsRoute(t *testing.T) {
	data := t.TempDir()
	address, _ := startTestIn(t, data, 0)
	_, before := get(t, address+"/settings", testToken)
	proxy, link := "/proxy/d=https%3A%2F%2F127.0.0.1", "/link/http%3A%2F%2F127.0.0.1%3A1%2Fa"
	var targets []string
	for _, up := range []string{"/..", "/%2e%2e", "/%2E.", "/..%2f..", "/..%5c..", `/..\..`, "/.", "/", "//", "/;", "/%00", "/%0d%0a"} {
		for _, route := range []string{"settings", testHash + "/remove", "removeAll", "hlsv2/probe", "yt/a", "a/downloader/list", "local-addon/manifest.json"} {
			for _, start := range []string{"", proxy, proxy + "/a", link, "/link", "/" + testHash + "/0", "/ftp", "/zip/stream", "/nzb/stream", "/subtitles.vtt"} {
				targets = append(targets, start+up+"/"+route)
			}
		}
	}
	targets = append(targets, "/"+testHash+"%2fremove", "/"+strings.ToUpper(testHash)+"/remove", "/%73ettings", "/proxy%2f..%2fsettings",
		"/zip/downloader/list", "/proxy/stream?d=http://127.0.0.1/", "/proxy/ip", "/proxy/hls/manifest.m3u8?d=http://127.0.0.1/",
		"/link/file%3A%2F%2F%2FC%3A%2FWindows%2Fwin.ini/a", "/link/C%3A%5CWindows%5Cwin.ini/a", "/link/ftp%3A%2F%2Fa.example%2Fa/a", "/link/%0d%0aX%3A/a",
		"/subtitles.vtt?from=file%3A%2F%2F%2FC%3A%2FWindows%2Fwin.ini", "/subtitles.vtt?from=C%3A%5CWindows%5Cwin.ini",
		"/opensubHash?videoUrl=file%3A%2F%2F%2FC%3A%2FWindows%2Fwin.ini")
	var asking sync.WaitGroup
	places := make(chan struct{}, 16)
	for _, target := range targets {
		asking.Go(func() {
			places <- struct{}{}
			defer func() { <-places }()
			got := raw(t, address, "GET "+keyPrefix+keyFor(testToken, target)+target+" HTTP/1.1\r\nHost: "+address[len("http://"):]+"\r\nConnection: close\r\n\r\n")
			if strings.HasPrefix(target, link+"/") && strings.Contains(got, "\r\nLocation: http://127.0.0.1:1/a\r\n") {
				return // The player tries it itself, as it does with any link.
			}
			if strings.HasPrefix(got, "HTTP/1.1 2") || strings.HasPrefix(got, "HTTP/1.1 3") || strings.Contains(got, "serverVersion") || strings.Contains(got, "[fonts]") {
				t.Errorf("%s: %.200q", target, got)
			}
		})
	}
	asking.Wait()
	if _, after := get(t, address+"/settings", testToken); after != before {
		t.Error("the settings changed")
	}
}

func TestTheSecretStaysInMemory(t *testing.T) {
	data := t.TempDir()
	address, end := startTestIn(t, data, 0)
	secrets := []string{testToken, keyFor(testToken, "/"+testHash+"/0")}
	for _, path := range []string{
		"/settings", "/network-info", "/device-info", "/heartbeat", "/casting", "/stats.json", "/" + testHash + "/stats.json", "/" + testHash + "/remove",
		"/proxy/d=https%3A%2F%2F127.0.0.1/a.m3u8", "/ftp/a.mkv?lz=a", "/zip/create?lz=a", "/nzb/stream?key=a", "/opensubHash?videoUrl=a", "/subtitles.vtt?from=a",
	} {
		for _, method := range []string{"GET", "HEAD", "POST", "OPTIONS"} {
			got := raw(t, address, fmt.Sprintf("%s %s HTTP/1.1\r\nHost: %s\r\nOrigin: %s\r\n%s: %s\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
				method, path, address[len("http://"):], testOrigin, tokenHeader, testToken))
			for _, secret := range secrets {
				if strings.Contains(got, secret) {
					t.Errorf("%s %s says the secret", method, path)
				}
			}
		}
	}
	if err := end(); err != nil {
		t.Fatal(err)
	}
	_ = filepath.WalkDir(data, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		if text, err := os.ReadFile(path); err != nil || bytes.Contains(text, []byte(testToken)) {
			t.Errorf("%s holds the secret, or can't be read: %v", path, err)
		}
		return nil
	})
}

// Any program can open connections. It must not keep the viewer from the film.
func TestACrowdAtTheDoorDoesNotStopThePage(t *testing.T) {
	address, _ := startTest(t, 0)
	host := address[len("http://"):]
	for i := range 1500 {
		line, err := net.Dial("tcp", host)
		if err != nil {
			t.Fatal(err)
		}
		defer line.Close()
		switch i % 3 {
		case 1:
			_, _ = io.WriteString(line, "GET /settings HTTP/1.1\r\nHost: ")
		case 2:
			_, _ = io.WriteString(line, "POST /create HTTP/1.1\r\nHost: "+host+"\r\nContent-Length: 1000000000\r\n\r\n{")
		}
	}
	began := time.Now()
	if code, _ := get(t, address+"/settings", testToken); code != 200 || time.Since(began) > time.Second {
		t.Errorf("the page: %d after %s", code, time.Since(began))
	}

	// Whoever has the token still can't fill the memory with a body.
	reader, writer := io.Pipe()
	defer reader.Close()
	var sent atomic.Int32
	go func() {
		block := bytes.Repeat([]byte(" "), 1<<20)
		for sent.Load() < 256 {
			if _, err := writer.Write(block); err != nil {
				return
			}
			sent.Add(1)
		}
		_ = writer.Close()
	}()
	r, _ := http.NewRequest("POST", address+"/create", bufio.NewReader(reader))
	r.Header.Set(tokenHeader, testToken)
	r.Header.Set("Origin", testOrigin)
	if answer, err := http.DefaultClient.Do(r); err == nil {
		_ = answer.Body.Close()
		if answer.StatusCode < 400 {
			t.Errorf("an endless body: %d", answer.StatusCode)
		}
	}
	_ = reader.Close()
	if sent.Load() >= 256 {
		t.Errorf("the engine read %d MB of a body", sent.Load())
	}
}
