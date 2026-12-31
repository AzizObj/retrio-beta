package api

import (
	"compress/gzip"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

// strict is a server that turns everybody away who doesn't name the page of its films.
func strict(t *testing.T, files map[string]string) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		text, found := files[r.URL.RequestURI()]
		switch {
		case r.Referer() != "https://films.example/":
			w.WriteHeader(http.StatusForbidden)
		case !found:
			http.NotFound(w, r)
		default:
			http.ServeContent(w, r, "", time.Time{}, strings.NewReader(text))
		}
	}))
	t.Cleanup(server.Close)
	return server
}

// addressesOf lists what a player opens for a playlist.
func addressesOf(list string) (addresses []string) {
	for line := range strings.Lines(list) {
		line = strings.TrimSpace(line)
		if at := playlistAddress.FindStringSubmatch(line); at != nil {
			addresses = append(addresses, at[1])
		} else if line != "" && line[0] != '#' {
			addresses = append(addresses, line)
		}
	}
	return addresses
}

func TestAStreamInPartsPlaysFromServersThatWantHeaders(t *testing.T) {
	parts := strict(t, map[string]string{"/far/2.ts?key=a%2Fb": "second part", "/far/key": "a key"})
	server := strict(t, map[string]string{
		"/films/master.m3u8": "#EXTM3U\r\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"العربية\",URI=\"/sound.m3u8\"\r\n" +
			"#EXT-X-STREAM-INF:BANDWIDTH=1\r\n720p/list.m3u8?a=1\r\n",
		"/sound.m3u8": "#EXTM3U\n#EXTINF:4,\nsound.aac",
		"/sound.aac":  "sound",
		"/films/720p/list.m3u8?a=1": "\xef\xbb\xbf#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"" + parts.URL + "/far/key\",IV=0x1\n" +
			"#EXT-X-MAP:URI=\"first%20one.mp4\"\n#EXTINF:4,\n\n../1.ts\n#EXTINF:4,\n" + parts.URL + "/far/2.ts?key=a%2Fb\n#EXT-X-ENDLIST",
		"/films/720p/first%20one.mp4": "the beginning",
		"/films/1.ts":                 "first part",
	})
	h := newHandler(t)
	options := "/proxy/d=" + url.QueryEscape(server.URL) + "&h=Referer%3Ahttps%3A%2F%2Ffilms.example%2F"
	seen := map[string]bool{}
	var open func(address string)
	open = func(address string) {
		r := httptest.NewRequest(http.MethodGet, address, nil)
		r.Header.Set("Range", "bytes=0-") // Players ask like this for a file whose size they don't know.
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != http.StatusOK && w.Code != http.StatusPartialContent {
			t.Fatalf("%s: %d %s", address, w.Code, w.Body)
		}
		text := w.Body.String()
		if length := w.Header().Get("Content-Length"); length != fmt.Sprint(len(text)) {
			t.Errorf("%s: %s bytes were promised, %d came", address, length, len(text))
		}
		if !strings.Contains(text, playlistMark) {
			seen[text] = true
			return
		}
		if w.Code != http.StatusOK || w.Header().Get("Content-Range") != "" {
			t.Errorf("%s: a changed playlist is no part of the old one", address)
		}
		if got := w.Header().Get("Content-Type"); got != playlistType {
			t.Errorf("%s: the player hears it is %s", address, got)
		}
		for _, next := range addressesOf(text) {
			open(next)
		}
	}
	open(options + "/films/master.m3u8")
	for _, part := range []string{"sound", "a key", "the beginning", "first part", "second part"} {
		if !seen[part] {
			t.Errorf("the player never got %q", part)
		}
	}
}

func TestAPlaylistKeepsWhatIsNoAddress(t *testing.T) {
	base, _ := url.Parse("https://a.example/films/list.m3u8?old=1")
	for line, want := range map[string]string{
		"#EXTM3U": "#EXTM3U",
		`#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://a",KEYFORMAT="x"`: `#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://a",KEYFORMAT="x"`,
		`#EXT-X-KEY:METHOD=AES-128,URI="data:text/plain,abc"`:      `#EXT-X-KEY:METHOD=AES-128,URI="data:text/plain,abc"`,
		`#EXT-X-KEY:METHOD=NONE`:                                   `#EXT-X-KEY:METHOD=NONE`,
		`#EXT-X-DATERANGE:ID="1",X-URI="a"`:                        `#EXT-X-DATERANGE:ID="1",X-URI="a"`,
		`#EXT-X-MAP:URI=""`:                                        `#EXT-X-MAP:URI=""`,
		"#EXTINF:4,a film, URI=\"no\"":                             "#EXTINF:4,a film, URI=\"no\"",
		"file:///C:/Windows/win.ini":                               "file:///C:/Windows/win.ini",
		"1.ts":                                                     "<https://a.example/films/1.ts>",
		"/1.ts?b=2":                                                "<https://a.example/1.ts?b=2>",
		"//b.example/1.ts":                                         "<https://b.example/1.ts>",
		"key%2F1/a|1.ts":                                           "<https://a.example/films/key%2F1/a%7C1.ts>",
		`#EXT-X-MAP:BYTERANGE="1@0",URI="a b.mp4"`:                 `#EXT-X-MAP:BYTERANGE="1@0",URI="<https://a.example/films/a%20b.mp4>"`,
	} {
		got, err := changePlaylist(line+"\n", base, func(part *url.URL) string { return "<" + part.String() + ">" })
		if err != nil || got != want+"\n" {
			t.Errorf("%s\n became %s instead of %s", line, got, want)
		}
	}
}

// Every address gets longer here. A server could send millions of short ones to fill the memory of the viewer.
func TestAPlaylistDoesNotFillTheMemory(t *testing.T) {
	base, _ := url.Parse("https://a.example/")
	long := strings.Repeat("a", 1000)
	list := strings.Repeat("a\n", mostPlaylist/2)
	if _, err := changePlaylist(list, base, func(*url.URL) string { return long }); err != errLongPlaylist {
		t.Fatalf("it went on with %v", err)
	}
}

// A playlist can lead anywhere. The sign-in for one site isn't for another, and none goes out in the open.
func TestAPlaylistDoesNotSpreadASignIn(t *testing.T) {
	origin, _ := url.Parse("https://films.example.co.uk")
	way := proxyWay{options: "d=https%3A%2F%2Ffilms.example.co.uk&h=a&r=b", origin: origin,
		headers: []string{"Authorization:Basic secret", "Cookie: a=b", "Referer:https://a.example/", "User-Agent:x"}}
	for part, want := range map[string]struct {
		same   bool
		signIn bool
	}{
		"https://films.example.co.uk/1.ts":      {true, true},
		"https://parts.example.co.uk/1.ts":      {false, true},
		"https://films.example.co.uk:8443/1.ts": {false, true},
		"http://films.example.co.uk/1.ts":       {false, false},
		"https://other.co.uk/1.ts":              {false, false},
		"https://films.example.co.uk.b.example": {false, false},
		"https://192.0.2.1/1.ts":                {false, false},
	} {
		address, _ := url.Parse(part)
		target := way.to(address)
		options, _, _ := strings.Cut(strings.TrimPrefix(target, "/proxy/"), "/")
		if same := options == way.options; same != want.same {
			t.Errorf("%s: %s", part, target)
			continue
		}
		if want.same {
			continue
		}
		values, err := url.ParseQuery(options)
		if err != nil || values.Get("d") != address.Scheme+"://"+address.Host || len(values["r"]) != 0 {
			t.Errorf("%s: %s", part, target)
		}
		headers := strings.Join(values["h"], "\n")
		if !strings.Contains(headers, "Referer:") || !strings.Contains(headers, "User-Agent:") {
			t.Errorf("%s doesn't hear what it wants: %s", part, headers)
		}
		if got := strings.Contains(headers, "Authorization") || strings.Contains(headers, "Cookie"); got != want.signIn {
			t.Errorf("%s: sign-in %t, want %t", part, got, want.signIn)
		}
	}
}

func TestAPlayerGetsAKeyForEveryPart(t *testing.T) {
	server := strict(t, map[string]string{"/a.m3u8": "#EXTM3U\n#EXTINF:4,\n1.ts\n"})
	target := "/proxy/d=" + url.QueryEscape(server.URL) + "&h=Referer%3Ahttps%3A%2F%2Ffilms.example%2F/a.m3u8"
	r := httptest.NewRequest(http.MethodGet, target, nil)
	r = r.WithContext(WithLock(context.Background(), func(target string) string { return "/key=" + target }))
	w := httptest.NewRecorder()
	newHandler(t).ServeHTTP(w, r)
	want := "/key=" + strings.TrimSuffix(target, "a.m3u8") + "1.ts"
	if got := addressesOf(w.Body.String()); len(got) != 1 || got[0] != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

// Whatever isn't a playlist goes on as it came, also when it is short or only a part of something.
func TestAFilmBehindAProxyStaysAsItIs(t *testing.T) {
	film := strings.Repeat("film", 100000)
	files := map[string]string{"/film": film, "/short": "#EXT", "/empty": "", "/text": "a text about\n#EXTM3U\n1.ts"}
	server := strict(t, files)
	h := newHandler(t)
	for name, text := range files {
		for asked, want := range map[string]string{"": text, "bytes=0-": text, "bytes=2-3": "part"} {
			if want == "part" {
				if len(text) < 4 {
					continue
				}
				want = text[2:4]
			}
			r := httptest.NewRequest(http.MethodGet, "/proxy/d="+url.QueryEscape(server.URL)+"&h=Referer%3Ahttps%3A%2F%2Ffilms.example%2F"+name, nil)
			if asked != "" && text != "" {
				r.Header.Set("Range", asked)
			}
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if got := w.Body.String(); got != want {
				t.Errorf("%s %s: %d and %d bytes instead of %d", name, asked, w.Code, len(got), len(want))
			}
		}
	}
}

// Add-ons copy the headers of a browser, and a browser can unpack more than a player.
func TestAPackedPlaylistIsUnpacked(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			w.Header().Set("Content-Encoding", "gzip")
			packed := gzip.NewWriter(w)
			defer packed.Close()
			_, _ = io.WriteString(packed, "#EXTM3U\n1.ts\n")
			return
		}
		_, _ = io.WriteString(w, "#EXTM3U\n1.ts\n")
	}))
	defer server.Close()
	options := "/proxy/d=" + url.QueryEscape(server.URL) + "&h=Accept-Encoding%3Agzip%2C+br"
	w := serve(t, newHandler(t), http.MethodGet, options+"/a", nil)
	if got := addressesOf(w.Body.String()); len(got) != 1 || got[0] != options+"/1.ts" {
		t.Errorf("%d %q", w.Code, w.Body)
	}
}
