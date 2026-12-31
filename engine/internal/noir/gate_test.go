package noir

import (
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/rivulet-kodi/rivulet-engine/internal/api"
	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

const (
	testToken  = "0123456789abcdef0123456789abcdef"
	testOwn    = "the engine itself"
	testOrigin = "https://app.example"
	testHash   = "0123456789abcdef0123456789ABCDEF01234567"
)

func testGate(next http.HandlerFunc) http.Handler {
	return newGate(next, Config{Token: testToken, Origin: testOrigin}, testOwn, &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 11470})
}

// testRequest is one of the page, if nothing changes it.
func testRequest(method, target string, change func(*http.Request)) *http.Request {
	r := httptest.NewRequest(method, target, nil)
	r.Host = "127.0.0.1:11470"
	r.Header.Set(tokenHeader, testToken)
	r.Header.Set("Origin", testOrigin)
	if change != nil {
		change(r)
	}
	return r
}

func status(gate http.Handler, r *http.Request) int {
	w := httptest.NewRecorder()
	gate.ServeHTTP(w, r)
	return w.Code
}

func TestGateRefusesStrangers(t *testing.T) {
	gate := testGate(func(http.ResponseWriter, *http.Request) {})
	for name, c := range map[string]struct {
		method string
		change func(*http.Request)
		want   int
	}{
		"the page":                {"GET", nil, 200},
		"a picture in the page":   {"GET", func(r *http.Request) { r.Header.Del("Origin") }, 403},
		"the engine's own secret": {"GET", func(r *http.Request) { r.Header.Set(tokenHeader, testOwn) }, 403},
		"the engine itself":       {"GET", func(r *http.Request) { r.Header.Set(tokenHeader, testOwn); r.Header.Del("Origin") }, 403},
		"the token in the query":  {"GET", func(r *http.Request) { r.Header.Del(tokenHeader); r.URL.RawQuery = "a=1&rivulet_token=" + testToken }, 403},
		"another name":            {"GET", func(r *http.Request) { r.Host = "localhost:11470" }, 200},
		"no token":                {"GET", func(r *http.Request) { r.Header.Del(tokenHeader) }, 403},
		"a wrong token":           {"GET", func(r *http.Request) { r.Header.Set(tokenHeader, testToken[1:]+"0") }, 403},
		"a part of the token":     {"GET", func(r *http.Request) { r.Header.Set(tokenHeader, testToken[:31]) }, 403},
		"a token and more":        {"GET", func(r *http.Request) { r.Header.Set(tokenHeader, testToken+"0") }, 403},
		"the page, no token":      {"GET", func(r *http.Request) { r.Header.Set("Origin", testOrigin); r.Header.Del(tokenHeader) }, 403},
		"another page":            {"GET", func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") }, 403},
		"a page like ours":        {"GET", func(r *http.Request) { r.Header.Set("Origin", testOrigin+".evil.example") }, 403},
		"our page without TLS":    {"GET", func(r *http.Request) { r.Header.Set("Origin", "http://app.example") }, 403},
		"a page without a name":   {"GET", func(r *http.Request) { r.Header.Set("Origin", "null") }, 403},
		"an empty origin":         {"GET", func(r *http.Request) { r.Header.Set("Origin", "") }, 403},
		"two pages":               {"GET", func(r *http.Request) { r.Header["Origin"] = []string{testOrigin, "https://evil.example"} }, 403},
		"this server as the page": {"GET", func(r *http.Request) { r.Header.Set("Origin", "http://127.0.0.1:11470") }, 403},
		"a name of a website":     {"GET", func(r *http.Request) { r.Host = "evil.example:11470" }, 403},
		"the address at home":     {"GET", func(r *http.Request) { r.Host = "192.168.1.3:11470" }, 403},
		"another port":            {"GET", func(r *http.Request) { r.Host = "127.0.0.1:80" }, 403},
		"no host":                 {"GET", func(r *http.Request) { r.Host = "" }, 403},
		"a question, our page":    {"OPTIONS", func(r *http.Request) { r.Header.Set("Origin", testOrigin); r.Header.Del(tokenHeader) }, 204},
		"a question, another":     {"OPTIONS", func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") }, 403},
		"a question, no page":     {"OPTIONS", func(r *http.Request) { r.Header.Del("Origin") }, 403},
		"deleting":                {"DELETE", nil, 403},
		"connecting":              {"CONNECT", nil, 403},
	} {
		if got := status(gate, testRequest(c.method, "/settings", c.change)); got != c.want {
			t.Errorf("%s: got %d, want %d", name, got, c.want)
		}
	}
}

func TestGateOpensOnlyWhatTheAppUses(t *testing.T) {
	gate := testGate(func(http.ResponseWriter, *http.Request) {})
	for _, path := range []string{
		"/settings", "/network-info", "/device-info", "/heartbeat", "/casting", "/casting/", "/create", "/stats.json",
		"/" + testHash + "/create", "/" + testHash + "/stats.json", "/" + testHash + "/0", "/" + testHash + "/-1",
		"/" + testHash + "/12/stats.json", "/" + testHash + "/0?tr=udp%3A%2F%2Ftracker.example",
		"/rar/create", "/zip/stream?key=1", "/7zip/create/a", "/tar/create", "/tgz/create", "/nzb/create", "/ftp/file.mkv?lz=1",
		"/opensubHash?videoUrl=a", "/subtitles.vtt?from=https%3A%2F%2Fa.example%2Fb.srt",
		"/free/manifest.json", "/free/catalog/movie/free.json", "/free/stream/movie/tt0032138.json",
		"/films", "/films/ar/meta/movie/tt0032138.json", "/films/ar/catalog/movie/top/search=a%2Fb.json",
		"/local-addon/manifest.json", "/local-addon/stream/movie/tt0032138.json", "/local-addon/meta/other/bt%3A" + testHash + ".json",
		"/proxy/d=https%3A%2F%2Fa.example/film.mkv?key=1", "/proxy/h=User-Agent%3Ax&d=https%3A%2F%2Fa.example%3A8080&r=a%3Ab/a/b%20c.mkv",
		"/proxy/d=https%3A%2F%2Fa.example/Film|One^{1}.mkv?key=1|2",
	} {
		if got := status(gate, testRequest("GET", path, nil)); got != 200 {
			t.Errorf("%s: got %d, want it open", path, got)
		}
	}
	for _, path := range []string{
		"/", "//", "/removeAll", "/list", "/metrics", "/probe?url=a", "/get-https?authKey=a", "/tracks/a", "/generate_url",
		"/hlsv2/probe?mediaURL=a", "/record", "/api/recordings", "/openapi.json", "/stream/" + testHash + "/0", "/yt/abc",
		"/local-addon", "/local-addon/catalog/other/local.json", "/local-addon/file/a", "/local-addon/meta/other/local%3Aa.json",
		"/local-addon/meta/other/bt%3A" + testHash[1:] + ".json", "/local-addon/meta/other/bt%3A" + testHash + "/a.json", "/iptv/manifest.json", "/torznab/a", "/bitmagnet/a", "/base64/encode", "/extractor/video",
		"/subtitlesTracks?subsUrl=a", "/subtitles.srt?from=a", "/hwaccel-profiler", "/film.m3u8", "/debug/pprof/", "/thumb.jpg",
		"/" + testHash, "/" + testHash + "/", "/" + testHash + "/remove", "/" + testHash + "/peers", "/" + testHash + "/0/subtitles.vtt",
		"/" + testHash + "/downloader/stats.json", "/" + testHash + "/downloader/add", "/" + testHash + "/..%2Fsettings", "/" + testHash + "/0x1",
		"/" + testHash + "%2Fremove", "/" + testHash[1:] + "/0", "/any/downloader/add", "/films/downloader/add", "/film", "/free/downloader/add", "/freed", "/settings/downloader/add", "/create/downloader/list",
		"/proxy", "/proxy/", "/proxy/stream?d=https%3A%2F%2Fa.example", "/proxy/hls/manifest.m3u8?d=https%3A%2F%2Fa.example", "/proxy/mpd/a", "/proxy/ip",
		"/proxy/a=b/film.mkv", "/proxy/d=file%3A%2F%2F%2Fc%3A%2Fa/b", "/proxy/d=a.example/b", "/proxy/d=ftp%3A%2F%2Fa.example/b", "/proxy%2Fstream/d=https%3A%2F%2Fa.example/x",
		"/pro%78y/d=https%3A%2F%2Fa.example/x", "/settings/../metrics", "/network-info/x", "/subtitles.vtt/x",
		"/link/https%3A%2F%2Fa.example%2Fb/film.mkv", "/link", "/link/", "/lin%6B/https%3A%2F%2Fa.example%2Fb/film.mkv",
	} {
		if got := status(gate, testRequest("GET", path, nil)); got != 403 {
			t.Errorf("%s: got %d, want it closed", path, got)
		}
	}
}

func TestAKeyOpensOneAddress(t *testing.T) {
	film := "/" + testHash + "/0"
	link := "/link/https%3A%2F%2Fa.example%2Fb%3Fc%3D1/film.mkv"
	proxy := "/proxy/d=https%3A%2F%2Fa.example&h=User-Agent%3Ax/"
	locked := func(target, address string) string { return keyPrefix + keyFor(testToken, address) + target }
	// The shell makes the same keys: src/stremio_app/stremio_server/engine.rs has these too.
	for address, want := range map[string]string{
		"/film?a=1":           "ce761462279bc3f4fbc0a4628400694c43760744c626f18462fd86124581cd0b",
		"/proxy/d=a/b/c?d=/e": "2c645fee45f6ce9e5f6dd8778a1c25138b602baf30b3af89337e0d3774d4f399",
	} {
		if got := keyFor(testToken, address); got != want {
			t.Errorf("%s: the shell and the engine don't agree: %s", address, got)
		}
	}
	for target, want := range map[string]string{
		locked(film, film): film,
		locked(film+"?tr=a%2f+|^[]&x", film+"?tr=a%2f+|^[]&x"):     film + "?tr=a%2f+|^[]&x",
		locked(film+"?", film+"?"):                                 film + "?",
		locked("/ftp/Show|01.mkv?lz=1", "/ftp/Show|01.mkv?lz=1"):   "/ftp/Show|01.mkv?lz=1",
		locked(link, link):                                         link,
		locked("/link/https%3A%2F%2Fa.example%2Fc/film.mkv", link): "",
		// The parts of a playlist, but nothing of another site or with other headers.
		locked(proxy+"720p/1.ts?a=/", proxy+"master.m3u8"):                   proxy + "720p/1.ts?a=/",
		locked(proxy+"Film|One.mkv", proxy+"Film|One.mkv"):                   proxy + "Film|One.mkv",
		locked("/proxy/d=https%3A%2F%2Fb.example/1.ts", proxy+"master.m3u8"): "",
		locked("/proxy/d=https%3A%2F%2Fa.example/1.ts", proxy+"master.m3u8"): "",
		locked(film, proxy+"master.m3u8"):                                    "",

		locked(film+"?a=1", film):                "",
		locked(film, film+"?a=1"):                "",
		locked("/"+testHash+"/1", film):          "",
		locked(locked(film, film), film):         "",
		keyPrefix + film:                         "",
		keyPrefix + testToken + testToken + film: "",
		"/x" + locked(film, film):                "",
		film + "?" + locked(film, film):          "",
		// A key never opens what a player has no business with.
		locked("/settings", "/settings"):                             "",
		locked("/stats.json", "/stats.json"):                         "",
		locked("/"+testHash+"/create", "/"+testHash+"/create"):       "",
		locked("/opensubHash?videoUrl=a", "/opensubHash?videoUrl=a"): "",
		locked("/casting", "/casting"):                               "",
	} {
		for _, method := range []string{"GET", "HEAD", "POST", "OPTIONS"} {
			seen := ""
			gate := testGate(func(_ http.ResponseWriter, r *http.Request) { seen = r.RequestURI })
			want, code := want, 200
			if want == "" || method == "POST" || method == "OPTIONS" {
				want, code = "", 403
			}
			got := status(gate, testRequest(method, target, func(r *http.Request) { r.Header = http.Header{} }))
			if got != code || seen != want {
				t.Errorf("%s %s: got %d and %q, want %d and %q", method, target, got, seen, code, want)
			}
		}
	}
}

// The engine tells the player to try a link itself. No other answer leads anywhere.
func TestOnlyALinkSendsThePlayerSomewhere(t *testing.T) {
	gate := testGate(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Location", "https://a.example/b")
		w.WriteHeader(http.StatusTemporaryRedirect)
	})
	for target, want := range map[string]string{
		"/link/https%3A%2F%2Fa.example%2Fb/film.mkv": "https://a.example/b",
		"/proxy/d=https%3A%2F%2Fa.example/film.mkv":  "",
		"/" + testHash + "/0":                        "",
		"/zip/stream?key=1":                          "",
	} {
		w := httptest.NewRecorder()
		gate.ServeHTTP(w, testRequest("GET", keyPrefix+keyFor(testToken, target)+target, func(r *http.Request) { r.Header = http.Header{} }))
		if got := w.Result().Header.Get("Location"); w.Code != http.StatusTemporaryRedirect || got != want {
			t.Errorf("%s: got %d and %q, want %q", target, w.Code, got, want)
		}
	}
}

func TestTheEngineReadsItsTorrents(t *testing.T) {
	gate := testGate(func(http.ResponseWriter, *http.Request) {})
	for secret, want := range map[string]int{testOwn: 200, testToken: 403, "": 403} {
		got := status(gate, testRequest("GET", "/"+testHash+"/0", func(r *http.Request) {
			r.Header.Del("Origin")
			r.Header.Set(tokenHeader, secret)
		}))
		if got != want {
			t.Errorf("%q: got %d, want %d", secret, got, want)
		}
	}
}

func TestGateKeepsTheTokenToItself(t *testing.T) {
	gate := testGate(func(_ http.ResponseWriter, r *http.Request) {
		if r.Header.Get(tokenHeader) != "" {
			t.Error("the token goes on")
		}
	})
	if got := status(gate, testRequest("GET", "/proxy/d=https%3A%2F%2Fa.example/b", nil)); got != 200 {
		t.Error(got)
	}
}

func TestGateMarksEveryAnswer(t *testing.T) {
	gate := testGate(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		w.Header().Set("Content-Security-Policy", "script-src *") // As a stranger would like it.
		for name, value := range map[string]string{
			"Set-Cookie": "a=b", "Location": "https://evil.example", "Refresh": "0;url=https://evil.example",
			"Clear-Site-Data": "*", "Link": "</x>; rel=preload", "X-Anything": "1", "Content-Range": "bytes 0-1/2",
		} {
			w.Header().Set(name, value)
		}
		_, _ = io.WriteString(w, "<script>")
		if err := http.NewResponseController(w).Flush(); err != nil {
			t.Error("the engine can't flush:", err)
		}
	})
	w := httptest.NewRecorder()
	gate.ServeHTTP(w, testRequest("GET", "/"+testHash+"/0", nil))
	header := w.Result().Header
	if header.Get("X-Content-Type-Options") != "nosniff" || header.Get("Content-Security-Policy") != "default-src 'none'; sandbox" {
		t.Errorf("the answer could run as a page: %v", header)
	}
	for _, name := range []string{"Set-Cookie", "Location", "Refresh", "Clear-Site-Data", "Link", "X-Anything"} {
		if header.Get(name) != "" {
			t.Errorf("a stranger sets %s", name)
		}
	}
	if header.Get("Content-Range") == "" {
		t.Error("the player doesn't learn which part it got")
	}
}

// Who may read an answer is decided by the gate, whatever the engine or a stranger says.
func TestGateDecidesWhoMayRead(t *testing.T) {
	for name, next := range map[string]http.HandlerFunc{
		"silent": func(http.ResponseWriter, *http.Request) {},
		"a key":  func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, `{"key":"a"}`) },
		"everybody": func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Access-Control-Allow-Origin", "*")
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Access-Control-Expose-Headers", "*")
			w.WriteHeader(http.StatusNotFound)
		},
	} {
		for _, page := range []bool{true, false} {
			w := httptest.NewRecorder()
			r := testRequest("POST", "/rar/create", nil)
			if !page {
				r = testRequest("GET", keyPrefix+keyFor(testToken, "/rar/create")+"/rar/create", func(r *http.Request) { r.Header = http.Header{} })
			}
			testGate(next).ServeHTTP(w, r)
			header, want := w.Result().Header, ""
			if page {
				want = testOrigin
			}
			if got := header.Values("Access-Control-Allow-Origin"); strings.Join(got, "|") != want {
				t.Errorf("%s, our page %v: %q may read it", name, page, got)
			}
			if header.Get("Access-Control-Allow-Credentials") != "" || strings.Contains(header.Get("Access-Control-Expose-Headers"), "*") {
				t.Errorf("%s: %v", name, header)
			}
			// Without this the page doesn't learn how long a site wants to be left alone.
			if page && !strings.Contains(header.Get("Access-Control-Expose-Headers"), "Retry-After") {
				t.Errorf("%s: the page can't read when to ask again", name)
			}
			if header.Get("Vary") != "Origin" || header.Get("X-Content-Type-Options") != "nosniff" {
				t.Errorf("%s: the answer isn't marked: %v", name, header)
			}
		}
	}
}

// The parts of a stream can lie on another server, which wants the same headers.
func TestThePlayerOpensEveryPartOfAStream(t *testing.T) {
	asked := map[string]string{}
	server := func(files map[string]string) string {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			asked[r.URL.Path] = r.Referer()
			_, _ = io.WriteString(w, files[r.URL.Path])
		}))
		t.Cleanup(s.Close)
		return s.URL
	}
	parts := server(map[string]string{"/2.ts": "second"})
	films := server(map[string]string{"/a/list.m3u8": "#EXTM3U\n#EXTINF:4,\n1.ts\n#EXTINF:4,\n" + parts + "/2.ts\n", "/a/1.ts": "first"})
	engine := api.New(nil, &settingsMap{}, nil, types.Config{AppPath: t.TempDir(), HTTPPort: 11470, AllowedOrigins: []string{testOrigin}, ProxyAllowPrivate: true})
	gate := testGate(engine.ServeHTTP)
	target := "/proxy/d=" + url.QueryEscape(films) + "&h=Referer%3Aa/a/list.m3u8"

	play := func(address string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		gate.ServeHTTP(w, testRequest("GET", address, func(r *http.Request) { r.Header = http.Header{} }))
		return w
	}
	list := play(keyPrefix + keyFor(testToken, target) + target)
	got := ""
	for line := range strings.Lines(list.Body.String()) {
		if line = strings.TrimSpace(line); !strings.HasPrefix(line, "#") {
			got += play(line).Body.String() + " "
		}
	}
	if got != "first second " || asked["/a/1.ts"] != "a" || asked["/2.ts"] != "a" {
		t.Errorf("the player got %q, the servers heard %v\n%s", got, asked, list.Body)
	}

	// The page doesn't need a key, and its own list holds none.
	w := httptest.NewRecorder()
	gate.ServeHTTP(w, testRequest("GET", target, nil))
	if strings.Contains(w.Body.String(), keyPrefix) || strings.Count(w.Body.String(), "\n/proxy/d=") != 2 {
		t.Errorf("the page got %s", w.Body)
	}
}

func TestGateOpensSavedFilms(t *testing.T) {
	gate := testGate(func(http.ResponseWriter, *http.Request) {})
	const film = "/saved/0123456789abcdef/film"
	player := func(target string) *http.Request {
		return testRequest("GET", keyPrefix+keyFor(testToken, target)+target, func(r *http.Request) {
			r.Header.Del("Origin")
			r.Header.Del(tokenHeader)
		})
	}
	stranger := func(r *http.Request) { r.Header.Del(tokenHeader) }
	for name, c := range map[string]struct {
		request *http.Request
		want    int
	}{
		"the page asks":               {testRequest("POST", "/saved/add", nil), 200},
		"a stranger asks":             {testRequest("POST", "/saved/add", stranger), 403},
		"the page wants a picture":    {testRequest("GET", "/saved/0123456789abcdef/poster", nil), 200},
		"the page wants the words":    {testRequest("GET", "/saved/0123456789abcdef/addon/meta/movie/tt1.json", nil), 200},
		"the page wants a record":     {testRequest("GET", "/saved/0123456789abcdef/item.json", nil), 403},
		"another folder":              {testRequest("GET", "/saved/../saved/x/film", nil), 403},
		"the player opens a film":     {player(film), 200},
		"the player opens a subtitle": {player("/saved/0123456789abcdef/sub00"), 200},
		"the player wants the list":   {player("/saved/list"), 403},
		"the player wants a picture":  {player("/saved/0123456789abcdef/poster"), 403},
		"no key":                      {testRequest("GET", film, func(r *http.Request) { r.Header.Del("Origin"); r.Header.Del(tokenHeader) }), 403},
	} {
		if got := status(gate, c.request); got != c.want {
			t.Errorf("%s: %d, want %d", name, got, c.want)
		}
	}
}
