package saved

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

var quick = times{
	silent: 150 * time.Millisecond, firstPause: 5 * time.Millisecond, lastPause: 20 * time.Millisecond,
	extra: time.Second, tick: 5 * time.Millisecond, busy: 5 * time.Millisecond,
	patience: 300 * time.Millisecond, look: 30 * time.Millisecond,
}

func filmOf(size int) []byte {
	data := make([]byte, size)
	rand.New(rand.NewSource(1)).Read(data)
	return data
}

// origin is a server with a film. Every request goes through before, which can answer itself.
type origin struct {
	*httptest.Server
	film   []byte
	mu     sync.Mutex
	ranges []string
	before func(w http.ResponseWriter, r *http.Request, count int) bool
}

func newOrigin(t *testing.T, film []byte) *origin {
	o := &origin{film: film}
	o.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		o.mu.Lock()
		o.ranges = append(o.ranges, r.Header.Get("Range"))
		count, before := len(o.ranges), o.before
		o.mu.Unlock()
		if before != nil && before(w, r, count) {
			return
		}
		w.Header().Set("Content-Type", "video/x-matroska")
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(o.film))
	}))
	t.Cleanup(o.Close)
	return o
}

func (o *origin) asked() []string {
	o.mu.Lock()
	defer o.mu.Unlock()
	return append([]string(nil), o.ranges...)
}

func (o *origin) do(before func(w http.ResponseWriter, r *http.Request, count int) bool) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.before = before
}

func open(t *testing.T, folder string, change func(*Config)) *Manager {
	config := Config{Folder: folder, Client: &http.Client{}, times: quick}
	if change != nil {
		change(&config)
	}
	m := New(config)
	t.Cleanup(m.Close)
	return m
}

func add(t *testing.T, m *Manager, link string) string {
	t.Helper()
	film, err := m.Add(Wish{Owner: "me", Link: link, About: json.RawMessage(`{"name":"A film"}`)})
	if err != nil {
		t.Fatal(err)
	}
	return film.ID
}

func until(t *testing.T, m *Manager, id string, is func(Film) bool) Film {
	t.Helper()
	var film Film
	for end := time.Now().Add(10 * time.Second); time.Now().Before(end); time.Sleep(2 * time.Millisecond) {
		for _, film = range m.List("me") {
			if film.ID == id && is(film) {
				return film
			}
		}
	}
	t.Fatalf("it never came to that: %+v", film)
	return film
}

func in(state State) func(Film) bool { return func(f Film) bool { return f.State == state } }

func check(t *testing.T, m *Manager, id string, want []byte) {
	t.Helper()
	got, err := os.ReadFile(m.path(id, filmFile))
	if err != nil || !bytes.Equal(got, want) {
		t.Fatalf("the film isn't whole: %d of %d bytes, %v", len(got), len(want), err)
	}
}

// send gives a part of the film and breaks the connection.
func (o *origin) send(w http.ResponseWriter, from, count int) {
	w.Header().Set("Content-Type", "video/x-matroska")
	w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", from, len(o.film)-1, len(o.film)))
	w.Header().Set("Content-Length", fmt.Sprint(len(o.film)-from))
	w.WriteHeader(http.StatusPartialContent)
	_, _ = w.Write(o.film[from:min(len(o.film), from+count)])
	w.(http.Flusher).Flush()
}

func start(r *http.Request) (from int) {
	_, _ = fmt.Sscanf(r.Header.Get("Range"), "bytes=%d-", &from)
	return from
}

func TestGoesOnAfterEveryBreak(t *testing.T) {
	o := newOrigin(t, filmOf(3<<20))
	o.do(func(w http.ResponseWriter, r *http.Request, count int) bool {
		switch {
		case count%3 == 0:
			http.Error(w, "too busy", http.StatusServiceUnavailable)
		case count < 9:
			o.send(w, start(r), 400<<10)
			panic(http.ErrAbortHandler)
		default:
			return false
		}
		return true
	})
	m := open(t, t.TempDir(), nil)
	id := add(t, m, o.URL+"/film?key=secret")
	film := until(t, m, id, in(Ready))
	check(t, m, id, o.film)
	if film.Size != 3<<20 || film.Done != film.Size {
		t.Errorf("size %d, done %d", film.Size, film.Done)
	}
	for i, asked := range o.asked()[3:] {
		if asked == "bytes=0-" {
			t.Errorf("request %d began from the start again", i+3)
		}
	}
	// Nothing on the disk has the key any more.
	data, _ := os.ReadFile(m.path(id, itemFile))
	if len(data) == 0 || bytes.Contains(data, []byte("secret")) {
		t.Errorf("the record still has the link: %s", data)
	}
}

// "bytes 0-399999/*": the server gives a part, and doesn't say of how much.
func TestAPartOfNobodyKnowsHowMuchIsNotTheFilm(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	o.do(func(w http.ResponseWriter, r *http.Request, _ int) bool {
		from := start(r)
		to := min(len(o.film), from+(400<<10))
		w.Header().Set("Content-Type", "video/x-matroska")
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/*", from, to-1))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(o.film[from:to])
		return true
	})
	m := open(t, t.TempDir(), nil)
	id := add(t, m, o.URL+"/film")
	until(t, m, id, in(Ready))
	check(t, m, id, o.film)
}

func TestLeavesASilentServer(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	o.do(func(w http.ResponseWriter, r *http.Request, count int) bool {
		if count > 2 {
			return false
		}
		if count == 2 {
			o.send(w, start(r), 300<<10)
		}
		<-r.Context().Done()
		return true
	})
	m := open(t, t.TempDir(), nil)
	id := add(t, m, o.URL)
	until(t, m, id, func(f Film) bool { return f.Stalled })
	until(t, m, id, in(Ready))
	check(t, m, id, o.film)
}

func TestGoesOnAfterANewStart(t *testing.T) {
	o := newOrigin(t, filmOf(2<<20))
	o.do(func(w http.ResponseWriter, r *http.Request, count int) bool {
		o.send(w, start(r), 1<<20)
		<-r.Context().Done()
		return true
	})
	folder := t.TempDir()
	m := New(Config{Folder: folder, Client: &http.Client{}, times: usualTimes})
	id := add(t, m, o.URL)
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(2 * time.Millisecond) {
		if part, err := os.Stat(m.path(id, partFile)); err == nil && part.Size() == 1<<20 {
			break
		}
	}
	m.Close()
	o.do(nil)
	count := len(o.asked())
	m = open(t, folder, nil)
	until(t, m, id, in(Ready))
	check(t, m, id, o.film)
	if asked := o.asked()[count:]; len(asked) != 1 || asked[0] != fmt.Sprintf("bytes=%d-", 1<<20-overlap) {
		t.Errorf("it asked for %v", asked)
	}
}

func TestMendsATornEnd(t *testing.T) {
	o := newOrigin(t, filmOf(2<<20))
	folder := t.TempDir()
	m := open(t, folder, func(c *Config) { c.Busy = func() bool { return true } })
	id := add(t, m, o.URL)
	until(t, m, id, in(Running))
	if err := m.Pause(id); err != nil {
		t.Fatal(err)
	}
	m.Close()
	torn := append(bytes.Clone(o.film[:1<<20]), make([]byte, 100)...)
	if err := os.WriteFile(m.path(id, partFile), torn, 0o600); err != nil {
		t.Fatal(err)
	}
	m = open(t, folder, nil)
	if film := until(t, m, id, in(Paused)); film.Done != int64(len(torn)) {
		t.Errorf("it knows %d bytes", film.Done)
	}
	if err := m.Resume(id, ""); err != nil {
		t.Fatal(err)
	}
	until(t, m, id, in(Ready))
	check(t, m, id, o.film)
}

func TestAnotherFileOnTheServerStartsAgain(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	var changed atomic.Bool
	o.do(func(w http.ResponseWriter, r *http.Request, count int) bool {
		if count == 1 {
			o.send(w, 0, 500<<10)
			o.mu.Lock()
			o.film = filmOf(1<<20 + 7)[7:]
			o.film = append(o.film, 1, 2, 3)
			o.mu.Unlock()
			changed.Store(true)
			panic(http.ErrAbortHandler)
		}
		return false
	})
	m := open(t, t.TempDir(), nil)
	id := add(t, m, o.URL)
	until(t, m, id, in(Ready))
	check(t, m, id, o.film)
}

func TestSaysWhyItCannotGoOn(t *testing.T) {
	for name, c := range map[string]struct {
		answer http.HandlerFunc
		change func(*Config)
		want   failure
	}{
		"the link is over": {func(w http.ResponseWriter, _ *http.Request) { http.Error(w, "", http.StatusForbidden) }, nil, failLink},
		"a page": {func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = io.WriteString(w, "<h1>Not today</h1>")
		}, nil, failKind},
		"a list of parts": {func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
			_, _ = io.WriteString(w, "#EXTM3U")
		}, nil, failKind},
		"no room": {nil, func(c *Config) { c.Room = func() int64 { return spareRoom + 1000 } }, failRoom},
		"always from the start": {func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "video/mp4")
			w.Header().Set("Content-Length", "1000000")
			_, _ = w.Write(make([]byte, 5000))
			w.(http.Flusher).Flush()
			panic(http.ErrAbortHandler)
		}, nil, failLink},
	} {
		t.Run(name, func(t *testing.T) {
			o := newOrigin(t, filmOf(1<<20))
			if c.answer != nil {
				o.do(func(w http.ResponseWriter, r *http.Request, _ int) bool { c.answer(w, r); return true })
			}
			m := open(t, t.TempDir(), c.change)
			id := add(t, m, o.URL)
			if film := until(t, m, id, in(Failed)); film.Reason != c.want {
				t.Errorf("the reason is %q", film.Reason)
			}
			if _, err := os.Stat(m.path(id, filmFile)); err == nil {
				t.Error("it says it has the film")
			}
		})
	}
}

func TestGoesOnWithANewLink(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	o.do(func(w http.ResponseWriter, r *http.Request, count int) bool {
		if r.URL.Path == "/new" {
			return false
		}
		if count > 1 {
			http.Error(w, "", http.StatusGone)
			return true
		}
		o.send(w, 0, 600<<10)
		panic(http.ErrAbortHandler)
	})
	m := open(t, t.TempDir(), nil)
	id := add(t, m, o.URL+"/old")
	until(t, m, id, in(Failed))
	if err := m.Resume(id, "file:///C:/Windows/win.ini"); err != errWrong {
		t.Errorf("another kind of link: %v", err)
	}
	if err := m.Resume(id, o.URL+"/new"); err != nil {
		t.Fatal(err)
	}
	until(t, m, id, in(Ready))
	check(t, m, id, o.film)
	if asked := o.asked(); asked[len(asked)-1] == "bytes=0-" {
		t.Error("it lost what it had")
	}
}

func TestOneAfterTheOther(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	release := make(chan struct{})
	o.do(func(_ http.ResponseWriter, r *http.Request, _ int) bool {
		if r.URL.Path == "/1" {
			select {
			case <-release:
			case <-r.Context().Done():
			}
		}
		return false
	})
	m := open(t, t.TempDir(), func(c *Config) { c.times = usualTimes })
	first := add(t, m, o.URL+"/1")
	time.Sleep(2 * time.Millisecond)
	second := add(t, m, o.URL+"/2")
	until(t, m, first, in(Running))
	if film := until(t, m, second, func(Film) bool { return true }); film.State != Waiting {
		t.Errorf("the second one is %s", film.State)
	}
	close(release)
	until(t, m, second, in(Ready))
	until(t, m, first, in(Ready))
}

func TestWaitsForThePlayer(t *testing.T) {
	o := newOrigin(t, filmOf(2<<20))
	var busy atomic.Bool
	busy.Store(true)
	m := open(t, t.TempDir(), func(c *Config) { c.Busy = busy.Load })
	id := add(t, m, o.URL)
	until(t, m, id, in(Running))
	time.Sleep(3 * quick.silent)
	if film := until(t, m, id, in(Running)); film.Done > pieceSize || film.Stalled {
		t.Errorf("%d bytes came, stalled %v", film.Done, film.Stalled)
	}
	busy.Store(false)
	until(t, m, id, in(Ready))
	check(t, m, id, o.film)
}

func TestPauseAndRemove(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	o.do(func(w http.ResponseWriter, r *http.Request, _ int) bool {
		o.send(w, start(r), 300<<10)
		<-r.Context().Done()
		return true
	})
	folder := t.TempDir()
	m := open(t, folder, func(c *Config) { c.times = usualTimes })
	id := add(t, m, o.URL)
	until(t, m, id, in(Running))
	if err := m.Pause(id); err != nil {
		t.Fatal(err)
	}
	until(t, m, id, in(Paused))
	time.Sleep(20 * time.Millisecond)
	until(t, m, id, in(Paused))
	if err := m.Resume(id, ""); err != nil {
		t.Fatal(err)
	}
	until(t, m, id, in(Running))
	if err := m.Remove(id); err != nil {
		t.Fatal(err)
	}
	if len(m.List("me")) != 0 || m.Pause(id) != errUnknown {
		t.Error("it is still there")
	}
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(2 * time.Millisecond) {
		if left, _ := os.ReadDir(folder); len(left) == 0 {
			return
		}
	}
	t.Error("its files are still there")
}

func TestLeavesOtherFoldersAlone(t *testing.T) {
	folder := t.TempDir()
	// The last one is what is left of a film that played when it was removed.
	for _, name := range []string{"0123456789abcdeG", "my films", "0123456789abcdef"} {
		if err := os.MkdirAll(filepath.Join(folder, name), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	open(t, folder, nil)
	left, _ := os.ReadDir(folder)
	if len(left) != 2 || left[0].Name() != "0123456789abcdeG" || left[1].Name() != "my films" {
		t.Errorf("left: %v", left)
	}
}

func post(m http.Handler, action, body string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	m.ServeHTTP(w, httptest.NewRequest("POST", "/saved/"+action, strings.NewReader(body)))
	return w
}

func get(m http.Handler, target string, header ...string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	r := httptest.NewRequest("GET", target, nil)
	for i := 0; i+1 < len(header); i += 2 {
		r.Header.Set(header[i], header[i+1])
	}
	m.ServeHTTP(w, r)
	return w
}

func TestGivesAFilmWithAllThatBelongsToIt(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	o.do(func(w http.ResponseWriter, r *http.Request, _ int) bool {
		switch r.URL.Path {
		case "/poster":
			_, _ = w.Write([]byte("\x89PNG\r\n\x1a\n and more"))
		case "/background":
			w.Header().Set("Content-Type", "image/png")
			_, _ = io.WriteString(w, "<html><script>alert(1)</script>")
		case "/ar.srt":
			_, _ = io.WriteString(w, "1\n00:00:01,000 --> 00:00:02,000\nهلا\n")
		default:
			return false
		}
		return true
	})
	m := open(t, t.TempDir(), nil)
	served := m.Before(http.NotFoundHandler())
	body := fmt.Sprintf(`{"owner":"me","link":"%[1]s/film?key=secret","about":{"name":"A film"},"meta":{"id":"tt1:x","type":"movie","name":"A film"},
		"source":{"base":"secret"},"pictures":{"poster":"%[1]s/poster","background":"%[1]s/background","../../evil":"%[1]s/poster"},
		"subtitles":[{"lang":"ara","label":"Arabic","link":"%[1]s/ar.srt"},{"lang":"eng","label":"","link":"file:///C:/x"}]}`, o.URL)
	answer := post(served, "add", body)
	var film Film
	if answer.Code != 200 || json.Unmarshal(answer.Body.Bytes(), &film) != nil {
		t.Fatalf("%d %s", answer.Code, answer.Body)
	}
	until(t, m, film.ID, in(Ready))

	list := post(served, "list", `{"owner":"me"}`)
	if text := list.Body.String(); list.Code != 200 || !strings.Contains(text, film.ID) || strings.Contains(text, "secret") || strings.Contains(text, o.URL) {
		t.Errorf("the list: %d %s", list.Code, text)
	}
	if text := post(served, "list", `{"owner":"somebody else"}`).Body.String(); strings.Contains(text, film.ID) {
		t.Errorf("somebody else sees it: %s", text)
	}
	at := "/saved/" + film.ID
	if part := get(served, at+"/film", "Range", "bytes=1000-1999"); part.Code != 206 || !bytes.Equal(part.Body.Bytes(), o.film[1000:2000]) {
		t.Errorf("a part of the film: %d", part.Code)
	}
	if picture := get(served, at+"/poster"); picture.Code != 200 || picture.Header().Get("Content-Type") != "image/png" {
		t.Errorf("the poster: %d %s", picture.Code, picture.Header())
	}
	if words := get(served, at+"/sub00"); words.Code != 200 || !strings.Contains(words.Body.String(), "هلا") || words.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("the subtitle: %d %s", words.Code, words.Header())
	}
	if meta := get(served, at+"/addon/meta/movie/tt1%3Ax.json"); meta.Code != 200 || !strings.Contains(meta.Body.String(), `{"meta":{"id":"tt1:x"`) {
		t.Errorf("the words: %d %s", meta.Code, meta.Body)
	}
	for _, target := range []string{
		at + "/background", at + "/sub01", at + "/item.json", at + "/meta.json", at + "/film.part", at + "/..%2fitem.json", at,
		at + "/addon/meta/movie/tt2.json", at + "/addon/meta/series/tt1%3Ax.json", at + "/addon/manifest.json", "/saved", "/saved/list",
		"/saved/0123456789abcdef/film", "/saved/%2e%2e/film",
	} {
		if code := get(served, target).Code; code == 200 {
			t.Errorf("%s is open", target)
		}
	}
	for action, body := range map[string]string{
		"add": `{"link":"ftp://x/y","about":{}}`, "pause": `{"id":"../.."}`, "remove": `{"id":""}`, "list": `no`, "resume": `{"id":"0123456789abcdef"}`,
	} {
		if code := post(served, action, body).Code; code < 400 {
			t.Errorf("%s took %s", action, body)
		}
	}
}
