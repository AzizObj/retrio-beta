package noir

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"math/rand/v2"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/anacrolix/torrent/bencode"
	"github.com/anacrolix/torrent/metainfo"
	lzstring "github.com/daku10/go-lz-string"

	"github.com/rivulet-kodi/rivulet-engine/internal/link"
)

// startTest runs the engine and returns its address and a function that ends it.
func startTest(t *testing.T, port int) (address string, end func() error) {
	t.Helper()
	return startTestIn(t, t.TempDir(), port)
}

func startTestIn(t *testing.T, data string, port int) (address string, end func() error) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	ready, ended := make(chan string, 1), make(chan error, 1)
	config := Config{Token: testToken, Origin: testOrigin, Data: data, Port: port, alone: true}
	go func() { ended <- Run(ctx, config, func(address string) { ready <- address }) }()
	select {
	case address = <-ready:
	case err := <-ended:
		cancel()
		t.Fatal(err)
	}
	var err error
	done := false
	end = func() error {
		if !done {
			done = true
			cancel()
			err = <-ended
		}
		return err
	}
	t.Cleanup(func() { _ = end() })
	return address, end
}

func get(t *testing.T, address, token string) (int, string) {
	t.Helper()
	r, err := http.NewRequest("GET", address, nil)
	if err != nil {
		t.Fatal(err)
	}
	if token != "" {
		r.Header.Set(tokenHeader, token)
		r.Header.Set("Origin", testOrigin)
	}
	client := http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
	answer, err := client.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer answer.Body.Close()
	body, err := io.ReadAll(answer.Body)
	if err != nil {
		t.Fatal(err)
	}
	return answer.StatusCode, string(body)
}

func TestRunAnswersTheAppOnly(t *testing.T) {
	address, end := startTest(t, 0)
	if code, body := get(t, address+"/settings", testToken); code != 200 || !strings.Contains(body, `"serverVersion":"`+serverVersion+`"`) || !strings.Contains(body, `"baseUrl":"`+address+`"`) {
		t.Errorf("the settings: %d %s", code, body)
	}
	if code, body := get(t, address+"/settings", ""); code != 403 || strings.Contains(body, "cache") {
		t.Errorf("without a token: %d %s", code, body)
	}
	if code, _ := get(t, address+"/stats.json", testToken); code != 200 {
		t.Errorf("the torrents: %d", code)
	}
	if err := end(); err != nil {
		t.Error("the engine ended with", err)
	}
	if _, err := net.DialTimeout("tcp", strings.TrimPrefix(address, "http://"), 100*time.Millisecond); err == nil {
		t.Error("the port is still open")
	}
}

func TestSubtitleAndHashRejectLocalSources(t *testing.T) {
	address, _ := startTest(t, 0)
	refused := func(route, target string) {
		code, body := get(t, address+route+url.QueryEscape(target+"?account=example-credential"), testToken)
		if code != http.StatusBadRequest || !strings.Contains(body, "blocked") || strings.Contains(body, "example-credential") {
			t.Errorf("%s%s: %d %s", route, target, code, body)
		}
	}
	for _, source := range []string{address, strings.Replace(address, "127.0.0.1", "localhost", 1)} {
		refused("/subtitles.vtt?from=", source+"/"+testHash+"/0")
		for _, path := range []string{"/zip/stream", "/proxy/d=http%3A%2F%2Fexample.com/film.mkv"} {
			refused("/subtitles.vtt?from=", source+path)
		}
		for _, path := range []string{"/settings", "/" + testHash + "/create", "/" + testHash + "/0/stats.json", "/opensubHash"} {
			refused("/subtitles.vtt?from=", source+path)
			refused("/opensubHash?videoUrl=", source+path)
		}
	}
}

// TestHashOfATorrent asks what the app asks when it plays a torrent.
func TestHashOfATorrent(t *testing.T) {
	const size = 300_000
	film := make([]byte, size)
	_, _ = rand.NewChaCha8([32]byte{}).Read(film)
	info := metainfo.Info{Name: "film.mkv", Length: size, PieceLength: 64 << 10}
	if err := info.GeneratePieces(func(metainfo.FileInfo) (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(film)), nil
	}); err != nil {
		t.Fatal(err)
	}
	var torrent metainfo.MetaInfo
	var err error
	if torrent.InfoBytes, err = bencode.Marshal(info); err != nil {
		t.Fatal(err)
	}
	var file bytes.Buffer
	if err := torrent.Write(&file); err != nil {
		t.Fatal(err)
	}

	// The whole film is in the cache, so nobody else is needed.
	hash, data := torrent.HashInfoBytes().HexString(), t.TempDir()
	folder := filepath.Join(data, hash, "files")
	if err := os.MkdirAll(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folder, "0"), film, 0o600); err != nil {
		t.Fatal(err)
	}
	address, _ := startTestIn(t, data, 0)
	r, _ := http.NewRequest("POST", address+"/create", strings.NewReader(fmt.Sprintf(`{"blob":"%x"}`, file.Bytes())))
	r.Header.Set(tokenHeader, testToken)
	r.Header.Set("Origin", testOrigin)
	answer, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	_ = answer.Body.Close()

	want := uint64(size)
	for i := 0; i < 64<<10; i += 8 {
		want += binary.LittleEndian.Uint64(film[i:]) + binary.LittleEndian.Uint64(film[size-64<<10+i:])
	}
	code, body := get(t, address+"/opensubHash?videoUrl="+url.QueryEscape(address+"/"+hash+"/0"), testToken)
	if code != 200 || !strings.Contains(body, fmt.Sprintf(`"hash":"%016x"`, want)) || !strings.Contains(body, `"size":300000`) {
		t.Errorf("%d %s, want %016x", code, body, want)
	}

	// The browser of the viewer saves the film with this address.
	target := "/" + hash + "/0?external=1&download=1"
	answer, err = http.Get(address + keyPrefix + keyFor(testToken, target) + target)
	if err != nil {
		t.Fatal(err)
	}
	defer answer.Body.Close()
	saved, err := io.ReadAll(answer.Body)
	if err != nil || answer.StatusCode != 200 || !bytes.Equal(saved, film) {
		t.Errorf("saving the film: %d, %d bytes, %v", answer.StatusCode, len(saved), err)
	}
	if name := answer.Header.Get("Content-Disposition"); !strings.HasPrefix(name, "attachment") {
		t.Errorf("the film is not saved as a file: %q", name)
	}
}

// expectAnotherPort starts the engine with a port that another program has.
func expectAnotherPort(t *testing.T, taken int) {
	t.Helper()
	address, _ := startTest(t, taken)
	if strings.HasSuffix(address, fmt.Sprintf(":%d", taken)) {
		t.Error("the engine took the port of another program")
	}
	if code, _ := get(t, address+"/settings", testToken); code != 200 {
		t.Errorf("on another port: %d", code)
	}
}

func TestRunLeavesAPortInUseAlone(t *testing.T) {
	other, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	expectAnotherPort(t, other.Addr().(*net.TCPAddr).Port)
}

func TestRunKeepsItsPort(t *testing.T) {
	address, _ := startTest(t, 0)
	if other, err := net.Listen("tcp4", strings.TrimPrefix(address, "http://")); err == nil {
		other.Close()
		t.Error("another program can join the port")
	}
}

func TestRunNeedsGoodSettings(t *testing.T) {
	good := Config{Token: testToken, Origin: testOrigin, Data: t.TempDir()}
	for name, change := range map[string]func(*Config){
		"no token":             func(c *Config) { c.Token = "" },
		"a short token":        func(c *Config) { c.Token = testToken[1:] },
		"no origin":            func(c *Config) { c.Origin = "" },
		"any origin":           func(c *Config) { c.Origin = "*" },
		"an origin with path":  func(c *Config) { c.Origin = testOrigin + "/" },
		"a file as the origin": func(c *Config) { c.Origin = "file:///c:/a" },
		"no folder":            func(c *Config) { c.Data = "" },
		"a part of a path":     func(c *Config) { c.Data = "data" },
		"no such port":         func(c *Config) { c.Port = 70000 },
		"too little memory":    func(c *Config) { c.Memory = leastMemory - 1 },
		"less than no memory":  func(c *Config) { c.Memory = -1 },
		"a short secret":       func(c *Config) { c.Secret = make([]byte, secretSize-1) },
	} {
		config := good
		change(&config)
		if err := Run(context.Background(), config, func(string) { t.Errorf("%s: it started", name) }); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
}

func TestBitTorrentWaitsForTheFirstTorrent(t *testing.T) {
	config := Config{Token: testToken, Origin: testOrigin, Data: t.TempDir(), alone: true}
	engines := newLazyEngines(config.engine(0), nil)
	if engines.ListEngines() == nil || engines.AllStats() == nil {
		t.Error("the page expects empty lists")
	}
	engines.RemoveAll()
	if _, known := engines.GetEngine(testHash); known || engines.RemoveEngine(testHash) != nil || startTestSnapshot(engines) != nil {
		t.Error("a question started BitTorrent")
	}
	if files, _ := os.ReadDir(config.Data); len(files) != 0 {
		t.Error("BitTorrent has files in", filepath.Join(config.Data, files[0].Name()))
	}
	if engines.Close() != nil {
		t.Error("closing failed")
	}
	if _, err := startTestEngine(engines); err == nil {
		t.Error("BitTorrent started after the end")
	}
}

// TestNothingReachesTheHomeNetwork asks for files on this computer in every way a link of an add-on could.
func TestNothingReachesTheHomeNetwork(t *testing.T) {
	if !onlyPublic {
		t.Skip("this build is for the lab")
	}
	var visits atomic.Int32
	home := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		visits.Add(1)
		_, _ = io.WriteString(w, "d8:announce")
	}))
	defer home.Close()
	line, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer line.Close()
	go func() {
		for {
			c, err := line.Accept()
			if err != nil {
				return
			}
			visits.Add(1)
			_ = c.Close()
		}
	}()
	address, _ := startTest(t, 0)
	packed := func(value any) string {
		text, _ := json.Marshal(value)
		out, err := lzstring.CompressToEncodedURIComponent(string(text))
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	port := home.URL[strings.LastIndex(home.URL, ":"):]
	var asking sync.WaitGroup
	for _, host := range []string{"127.0.0.1", "localhost", "[::1]", "[::ffff:127.0.0.1]", "2130706433", "0.0.0.0"} {
		site := "http://" + host + port
		news := "nntp://a:b@" + strings.Replace(line.Addr().String(), "127.0.0.1", host, 1) + "/1"
		for _, path := range []string{
			"/proxy/" + url.Values{"d": {site}}.Encode() + "/film.mkv",
			"/ftp/film.mkv?lz=" + packed(map[string]string{"ftpUrl": "ftp://" + strings.TrimPrefix(news, "nntp://a:b@")}),
			"/ftp/film.mkv?lz=" + packed(map[string]string{"ftpUrl": site + "/film.mkv"}),
			"/rar/create?lz=" + packed(map[string]any{"urls": []string{site + "/film.rar"}}),
			"/nzb/create?lz=" + packed(map[string]any{"nzbUrl": site + "/film.nzb", "servers": []string{news}}),
			"/subtitles.vtt?from=" + url.QueryEscape(site+"/film.srt"),
			"/opensubHash?videoUrl=" + url.QueryEscape(site+"/film.mkv"),
		} {
			asking.Go(func() {
				if code, body := get(t, address+path, testToken); code < 400 && !strings.Contains(body, "error") {
					t.Errorf("%.60s: %d %.100s", path, code, body)
				}
			})
		}
		r, _ := http.NewRequest("POST", address+"/create", strings.NewReader(`{"from":"`+site+`/film.torrent"}`))
		r.Header.Set(tokenHeader, testToken)
		r.Header.Set("Origin", testOrigin)
		if answer, err := http.DefaultClient.Do(r); err == nil {
			_ = answer.Body.Close()
			if answer.StatusCode < 400 {
				t.Errorf("a torrent file from %s: %d", host, answer.StatusCode)
			}
		}
	}
	// The player tries a link that the engine doesn't read, so the answer may only send it to the link itself.
	for _, host := range []string{"127.0.0.1", "localhost", "[::1]", "[::ffff:127.0.0.1]", "0.0.0.0"} {
		asking.Go(func() {
			site := "http://" + host + port + "/film.mkv"
			target := link.Path(site)
			got := raw(t, address, "GET "+keyPrefix+keyFor(testToken, target)+target+" HTTP/1.1\r\nHost: "+address[len("http://"):]+"\r\nConnection: close\r\n\r\n")
			if !strings.HasPrefix(got, "HTTP/1.1 307") || !strings.Contains(got, "\r\nLocation: "+site+"\r\n") {
				t.Errorf("a link to %s: %.200q", host, got)
			}
		})
	}
	asking.Wait()
	if n := visits.Load(); n > 0 {
		t.Errorf("%d visits in the home network", n)
	}
}
