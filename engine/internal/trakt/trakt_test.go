package trakt

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/account"
)

const (
	somebody = "main"
	another  = "0f8fad5b-d9cb-469f-a165-70867728950e"
)

// theirs is a Trakt that lives in the test.
type theirs struct {
	*httptest.Server
	t *testing.T

	mu       sync.Mutex
	said     []string // "POST /scrobble/stop {…}"
	typed    bool     // The person typed the code.
	denied   int      // What the question for the tokens gets instead.
	access   string
	refresh  string
	life     int
	numbers  int
	renewals int
	answers  map[string][]int // What the next requests to a path get. 0 breaks the line after Trakt took it.
	after    string           // Retry-After
	history  string
	page     string
	name     string
	nobody   int      // So often they don't say whose account it is.
	unknown  []string // What a history doesn't take, although the answer is a yes.
}

func newTheirs(t *testing.T) *theirs {
	s := &theirs{t: t, life: 7 * 24 * 3600, answers: map[string][]int{}, page: "https://trakt.tv/activate", name: "somebody"}
	s.Server = httptest.NewServer(http.HandlerFunc(s.serve))
	t.Cleanup(s.Close)
	return s
}

func (s *theirs) serve(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	s.mu.Lock()
	defer s.mu.Unlock()
	path := r.URL.Path
	if r.Header.Get("trakt-api-key") != "app" || r.Header.Get("trakt-api-version") != "2" {
		s.t.Errorf("%s: the app doesn't say who it is", path)
	}
	var question map[string]any
	_ = json.Unmarshal(body, &question)
	if strings.HasPrefix(path, "/oauth/") {
		if question["client_id"] != "app" {
			s.t.Errorf("%s: no number of the app", path)
		}
		if _, has := question["client_secret"]; has {
			s.t.Errorf("%s: there is no secret in an app that everybody has", path)
		}
	} else if s.access == "" || r.Header.Get("Authorization") != "Bearer "+s.access {
		s.said = append(s.said, "refused "+path)
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	s.said = append(s.said, strings.TrimSpace(r.Method+" "+path+" "+string(body)))
	if next := s.answers[path]; len(next) > 0 {
		s.answers[path] = next[1:]
		if next[0] == 0 {
			panic(http.ErrAbortHandler)
		}
		if next[0] != http.StatusOK {
			if s.after != "" {
				w.Header().Set("Retry-After", s.after)
			}
			w.WriteHeader(next[0])
			return
		}
	}
	give := func() {
		s.numbers++
		s.access, s.refresh = fmt.Sprintf("access-%d", s.numbers), fmt.Sprintf("refresh-%d", s.numbers)
		_ = json.NewEncoder(w).Encode(map[string]any{"access_token": s.access, "refresh_token": s.refresh, "expires_in": s.life})
	}
	switch path {
	case "/oauth/device/code":
		_ = json.NewEncoder(w).Encode(map[string]any{"device_code": "device", "user_code": "5055CC52", "verification_url": s.page, "expires_in": 600, "interval": 5})
	case "/oauth/device/token":
		switch {
		case s.denied != 0:
			w.WriteHeader(s.denied)
		case !s.typed:
			w.WriteHeader(http.StatusBadRequest)
		default:
			give()
		}
	case "/oauth/token":
		s.renewals++
		if question["refresh_token"] != s.refresh {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"error":"invalid_grant"}`))
			return
		}
		give()
	case "/oauth/revoke":
		if question["token"] == s.access {
			s.access, s.refresh = "", ""
		}
		_, _ = w.Write([]byte("{}"))
	case "/users/settings":
		if s.nobody > 0 {
			s.nobody--
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		_, _ = w.Write([]byte(`{"user":{"username":"` + s.name + `","ids":{"slug":"x","uuid":"id of ` + s.name + `"}}}`))
	case "/sync/history":
		added := 1
		for _, word := range s.unknown {
			if strings.Contains(string(body), word) {
				added = 0
			}
		}
		w.WriteHeader(http.StatusCreated)
		_, _ = fmt.Fprintf(w, `{"added":{"movies":0,"episodes":%d},"not_found":{"movies":[],"episodes":[]}}`, added)
	case "/sync/history/movies", "/sync/history/episodes":
		if r.URL.Query().Get("page") != "1" || s.history == "" {
			_, _ = w.Write([]byte("[]"))
			return
		}
		_, _ = w.Write([]byte(s.history))
	default:
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte("{}"))
	}
}

func tokenOf(p *person) (string, error) {
	var used string
	err := p.account.Use(1, func(token string) error { used = token; return nil })
	return used, err
}

// told is what Trakt heard about films, without the rest.
func (s *theirs) told() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	var told []string
	for _, line := range s.said {
		if strings.HasPrefix(line, "POST /scrobble/") || strings.HasPrefix(line, "POST /sync/") {
			told = append(told, line)
		}
	}
	return told
}

func (s *theirs) set(change func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	change()
}

// clock is a time that only goes on when the test says so, or when somebody sleeps.
type clock struct {
	mu    sync.Mutex
	at    time.Time
	slept []time.Duration
}

func (c *clock) now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.at
}

func (c *clock) pass(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.at = c.at.Add(d)
}

func (c *clock) sleep(ctx context.Context, d time.Duration) bool {
	c.pass(d)
	c.mu.Lock()
	c.slept = append(c.slept, d)
	c.mu.Unlock()
	return account.Sleep(ctx, time.Millisecond)
}

type app struct {
	*Trakt
	t       *testing.T
	theirs  *theirs
	clock   *clock
	handler http.Handler
}

func open(t *testing.T, s *theirs, c *clock, folder string, find Finder) *app {
	t.Helper()
	trakt := prepare(newCaller("app", s.URL, s.URL), folder, bytes.Repeat([]byte{7}, 32), find)
	trakt.now, trakt.sleep = c.now, c.sleep
	trakt.start()
	t.Cleanup(trakt.Close)
	return &app{trakt, t, s, c, trakt.Before(http.NotFoundHandler())}
}

func newApp(t *testing.T) *app {
	return open(t, newTheirs(t), &clock{at: time.Date(2026, 12, 30, 20, 0, 0, 0, time.UTC)}, t.TempDir(), nil)
}

func (a *app) send(method, path, body string) (int, status) {
	a.t.Helper()
	recorder := httptest.NewRecorder()
	a.handler.ServeHTTP(recorder, httptest.NewRequest(method, path, strings.NewReader(body)))
	var s status
	if recorder.Code == http.StatusOK {
		if err := json.Unmarshal(recorder.Body.Bytes(), &s); err != nil {
			a.t.Fatal(err)
		}
		for _, secret := range []string{"access-", "refresh-", `"device"`} {
			if strings.Contains(recorder.Body.String(), secret) {
				a.t.Fatalf("the page got a secret: %s", recorder.Body)
			}
		}
	}
	return recorder.Code, s
}

func (a *app) until(what string, is func() bool) {
	a.t.Helper()
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(2 * time.Millisecond) {
		if is() {
			return
		}
	}
	a.t.Fatalf("it never came to this: %s\nTrakt heard: %q", what, a.theirs.told())
}

func (a *app) state(id string) status {
	a.t.Helper()
	_, s := a.send("GET", "/trakt/"+id, "")
	return s
}

func (a *app) connect(id string) {
	a.t.Helper()
	a.theirs.set(func() { a.theirs.typed = true })
	if code, _ := a.send("POST", "/trakt/"+id+"/connect", ""); code != http.StatusOK {
		a.t.Fatal("no code:", code)
	}
	a.until("connected", func() bool { return a.state(id).State == "on" })
}

func (a *app) watch(action string, progress float64, title string) {
	a.t.Helper()
	body := fmt.Sprintf(`{"action":%q,"progress":%v,%s}`, action, progress, title)
	if code, _ := a.send("POST", "/trakt/main/watch", body); code != http.StatusNoContent {
		a.t.Fatal("not taken:", code, body)
	}
}

// quiet waits until everything is sent.
func (a *app) quiet() {
	a.t.Helper()
	a.until("nothing left to send", func() bool {
		p := a.person(somebody)
		p.mu.Lock()
		defer p.mu.Unlock()
		return len(p.saved.Queue) == 0
	})
}

const (
	film    = `"type":"movie","imdb":"tt0068646","name":"The Godfather","year":1972`
	other   = `"type":"movie","imdb":"tt0071562","name":"The Godfather Part II","year":1974`
	episode = `"type":"series","imdb":"tt0944947","name":"Game of Thrones","season":1,"number":2`
)

func (a *app) expect(want ...string) {
	a.t.Helper()
	told := a.theirs.told()
	ok := len(told) == len(want)
	for i := 0; ok && i < len(want); i++ {
		for _, part := range strings.Split(want[i], " … ") {
			ok = ok && strings.Contains(told[i], part)
		}
	}
	if !ok {
		a.t.Errorf("Trakt heard\n%s\nand not\n%s", strings.Join(told, "\n"), strings.Join(want, "\n"))
	}
}

func TestConnects(t *testing.T) {
	a := newApp(t)
	if s := a.state(somebody); s.State != "off" {
		t.Fatal(s)
	}
	_, s := a.send("POST", "/trakt/main/connect", "")
	if s.State != "waiting" || s.Code != "5055CC52" || s.URL != "https://trakt.tv/activate" || s.Until == nil {
		t.Fatal("no code to type:", s)
	}
	a.theirs.set(func() { a.theirs.typed = true })
	a.until("connected", func() bool { return a.state(somebody).State == "on" })
	if s := a.state(somebody); s.Name != "somebody" || s.Code != "" {
		t.Error(s)
	}
	if s := a.state(another); s.State != "off" {
		t.Error("everybody has their own account:", s)
	}
}

func TestSaysNoLikeTheyDo(t *testing.T) {
	for _, status := range []int{http.StatusNotFound, http.StatusConflict, http.StatusGone, http.StatusTeapot} {
		a := newApp(t)
		a.theirs.denied = status
		a.send("POST", "/trakt/main/connect", "")
		a.until("off again", func() bool { return a.state(somebody).State == "off" })
	}
}

func TestOpensOnlyTheirPage(t *testing.T) {
	for _, page := range []string{"http://trakt.tv/activate", "https://trakt.tv.example.com/", "https://nottrakt.tv/", "https://a@trakt.tv/", "javascript:alert(1)", ""} {
		a := newApp(t)
		a.theirs.page = page
		if code, _ := a.send("POST", "/trakt/main/connect", ""); code != http.StatusBadGateway {
			t.Error("taken:", page)
		}
	}
}

func TestTellsWhatIsWatched(t *testing.T) {
	a := newApp(t)
	a.watch("stop", 95, film) // Nobody is connected, so this goes nowhere.
	a.connect(somebody)
	a.watch("start", 0, film)
	a.quiet()
	a.watch("pause", 40.123, film)
	a.quiet()
	a.watch("start", 40.2, film)
	a.quiet()
	a.watch("at", 60, film)
	a.watch("stop", 91, film)
	a.quiet()
	a.expect(
		`/scrobble/start … "progress":0 … "imdb":"tt0068646" … "year":1972`,
		`/scrobble/pause … "progress":40.12`,
		`/scrobble/start … "progress":40.2`,
		`/scrobble/stop … "progress":91`,
	)
	a.watch("start", 92, film)
	a.watch("stop", 99, film)
	a.quiet()
	if told := a.theirs.told(); len(told) != 4 {
		t.Error("the credits were a second time:", told[4:])
	}
	if s := a.state(somebody); s.Sent == nil || s.Waiting != 0 {
		t.Error(s)
	}
}

func TestNamesEpisodes(t *testing.T) {
	find := func(_ context.Context, imdb string, season, number int) int {
		if imdb == "tt0944947" && season == 1 && number == 2 {
			return 63057
		}
		return 0
	}
	a := open(t, newTheirs(t), &clock{at: time.Now()}, t.TempDir(), find)
	a.connect(somebody)
	a.watch("stop", 90, episode)
	a.quiet()
	a.expect(`/scrobble/stop {"episode":{"ids":{"tmdb":63057}},"progress":90}`)

	// They don't know the number, and take the series instead.
	a.theirs.set(func() { a.theirs.answers["/scrobble/pause"] = []int{404, 200} })
	a.watch("pause", 30, episode)
	a.quiet()
	a.expect(`tmdb`, `"tmdb":63057`, `/scrobble/pause {"episode":{"number":2,"season":1},"progress":30,"show":{"ids":{"imdb":"tt0944947"}}}`)
}

func TestWaitsForTheInternet(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	a.theirs.set(func() { a.theirs.answers["/scrobble/stop"] = []int{502, 503} })
	a.watch("stop", 90, film)
	a.quiet()
	told := a.theirs.told()
	if last := told[len(told)-1]; !strings.Contains(last, `/scrobble/stop`) && !strings.Contains(last, "/sync/history") {
		t.Error("it was lost:", told)
	}
}

func TestDoesNotTellTwice(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	// Trakt took it, but the answer was lost.
	a.theirs.set(func() {
		a.theirs.answers["/scrobble/stop"] = []int{0}
		a.theirs.history = `[{"movie":{"ids":{"imdb":"tt0068646"}}}]`
	})
	a.watch("stop", 90, film)
	a.quiet()
	a.expect(`/scrobble/stop`)
}

func TestKeepsTheTimeOfWhatWaited(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	a.theirs.set(func() { a.theirs.answers["/scrobble/stop"] = []int{503} })
	at := a.clock.now()
	a.watch("stop", 90, episode)
	a.quiet()
	a.expect(`/scrobble/stop`, `/sync/history {"shows" … "number":1 … "number":2 … "watched_at":"`+at.Format(time.RFC3339))
}

func TestObeysTheirPace(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	a.theirs.set(func() {
		a.theirs.answers["/scrobble/stop"] = []int{429}
		a.theirs.after = "77"
	})
	a.watch("stop", 40, film)
	a.quiet()
	a.clock.mu.Lock()
	defer a.clock.mu.Unlock()
	for _, d := range a.clock.slept {
		if d == 77*time.Second {
			return
		}
	}
	t.Error("it didn't wait as long as they said:", a.clock.slept)
}

func TestDropsWhatTheyNeverTake(t *testing.T) {
	for _, status := range []int{400, 404, 409, 422} {
		a := newApp(t)
		a.connect(somebody)
		a.theirs.set(func() { a.theirs.answers["/scrobble/stop"] = []int{status} })
		a.watch("stop", 90, film)
		a.watch("stop", 90, other)
		a.quiet()
		a.expect(`tt0068646`, `tt0071562`)
	}
}

func TestChangesTheTokensInTime(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	a.clock.pass(6*24*time.Hour + time.Hour)
	a.watch("start", 5, film)
	a.quiet()
	if a.theirs.renewals != 1 {
		t.Error("asked for new tokens so many times:", a.theirs.renewals)
	}
	// They were changed somewhere else, and Trakt refuses ours earlier than it said.
	a.theirs.set(func() { a.theirs.access = "gone" })
	a.watch("pause", 6, film)
	a.quiet()
	a.expect(`/scrobble/start`, `/scrobble/pause`)
	if s := a.state(somebody); s.State != "on" {
		t.Error(s)
	}
}

func TestAsksOnceForNewTokens(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	a.clock.pass(6*24*time.Hour + time.Hour)
	p := a.person(somebody)
	var all sync.WaitGroup
	for range 20 {
		all.Go(func() {
			if token, err := tokenOf(p); err != nil || token != "access-2" {
				t.Error(token, err)
			}
		})
	}
	all.Wait()
	if a.theirs.renewals != 1 {
		t.Error("a token that works once was used so many times:", a.theirs.renewals)
	}
}

func TestSaysWhenItHasToConnectAgain(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	a.theirs.set(func() { a.theirs.access, a.theirs.refresh = "gone", "gone" })
	a.watch("stop", 90, film)
	a.until("asks again", func() bool { return a.state(somebody).State == "again" })
	a.watch("stop", 90, other)
	if s := a.state(somebody); s.Waiting != 2 || s.Name != "somebody" {
		t.Fatal("what was watched since then is lost:", s)
	}
	a.connect(somebody)
	a.quiet()
	told := a.theirs.told()
	if len(told) != 2 {
		t.Error("not everything came after the new connection:", told)
	}

	// Another account gets nothing of the first one.
	a.theirs.set(func() { a.theirs.access, a.theirs.refresh, a.theirs.name = "gone", "gone", "stranger" })
	a.watch("stop", 50, film)
	a.until("asks again", func() bool { return a.state(somebody).State == "again" })
	a.connect(somebody)
	a.quiet()
	if len(a.theirs.told()) != 2 {
		t.Error("a stranger got it:", a.theirs.told())
	}
}

func TestGoesOnAfterANewStart(t *testing.T) {
	folder, s, c := t.TempDir(), newTheirs(t), &clock{at: time.Date(2026, 12, 30, 20, 0, 0, 0, time.UTC)}
	first := open(t, s, c, folder, nil)
	first.connect(somebody)
	first.watch("start", 1, film)
	first.quiet()
	first.watch("at", 88, film) // Here the computer goes off.
	first.Close()
	files, _ := filepath.Glob(filepath.Join(folder, Route, "*"))
	if len(files) != 1 {
		t.Fatal(files)
	}
	data, err := os.ReadFile(files[0])
	for _, secret := range []string{"access-1", "refresh-1", "tt0068646", "somebody"} {
		if err != nil || bytes.Contains(data, []byte(secret)) {
			t.Error("anybody can read it on the disk:", secret, err)
		}
	}
	at := c.now()
	c.pass(3 * time.Hour)
	second := open(t, s, c, folder, nil)
	second.quiet()
	second.expect(`/scrobble/start`, `/sync/history {"movies" … "watched_at":"`+at.Format(time.RFC3339))
	if s := second.state(somebody); s.State != "on" || s.Name != "somebody" {
		t.Error(s)
	}
	// The file of one person is nothing for another.
	if err := os.WriteFile(filepath.Join(folder, Route, another+ending), data, 0o600); err != nil {
		t.Fatal(err)
	}
	if s := second.state(another); s.State != "off" {
		t.Error("somebody took the account of another person:", s)
	}
}

func TestLeaves(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	a.watch("at", 30, film)
	if _, s := a.send("POST", "/trakt/main/leave", ""); s.State != "off" || s.Name != "" || s.Sent != nil {
		t.Error(s)
	}
	a.until("Trakt knows it", func() bool { a.theirs.mu.Lock(); defer a.theirs.mu.Unlock(); return a.theirs.access == "" })
	a.watch("stop", 90, film)
	if files, _ := filepath.Glob(filepath.Join(a.folder, "*")); len(files) != 0 {
		t.Error("something is left:", files)
	}
	if told := a.theirs.told(); len(told) != 0 {
		t.Error("it still tells:", told)
	}
	// A code that nobody typed is no use after a goodbye.
	a.theirs.set(func() { a.theirs.typed = false })
	a.send("POST", "/trakt/main/connect", "")
	a.send("POST", "/trakt/main/leave", "")
	a.theirs.set(func() { a.theirs.typed = true })
	time.Sleep(20 * time.Millisecond)
	if s := a.state(somebody); s.State != "off" {
		t.Error(s)
	}
}

func TestTheNextTitleEndsTheOneBefore(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	a.watch("at", 85, film)
	a.watch("start", 0, other)
	a.quiet()
	a.expect(`/scrobble/stop … tt0068646`, `/scrobble/start … tt0071562`)
}

func TestTakesNothingOdd(t *testing.T) {
	a := newApp(t)
	for _, body := range []string{
		"", "[]", `{"action":"start"}`, `{"action":"delete","progress":1,` + film + `}`, `{"action":"start","progress":101,` + film + `}`,
		`{"action":"start","progress":-1,` + film + `}`, `{"action":"start","progress":1,"type":"movie","imdb":"1"}`,
		`{"action":"start","progress":1,"type":"series","imdb":"tt0944947"}`, `{"action":"start","progress":1,"type":"channel","imdb":"tt0944947"}`,
		`{"action":"start","progress":1,"type":"movie","imdb":"tt0068646","name":"` + strings.Repeat("a", 600) + `"}`,
	} {
		if code, _ := a.send("POST", "/trakt/main/watch", body); code != http.StatusBadRequest {
			t.Errorf("%d for %.80s", code, body)
		}
	}
	for _, path := range []string{"/trakt/", "/trakt/x", "/trakt/../main", "/trakt/MAIN", "/trakt/main/token", "/trakt/main/connect", "/trakt/main/leave"} {
		if code, _ := a.send("GET", path, ""); code != http.StatusNotFound {
			t.Errorf("%d for %s", code, path)
		}
	}
}

func TestWithoutANumberThereIsNothing(t *testing.T) {
	trakt := New("", t.TempDir(), nil, nil)
	defer trakt.Close()
	recorder := httptest.NewRecorder()
	trakt.Before(http.NotFoundHandler()).ServeHTTP(recorder, httptest.NewRequest("GET", "/trakt/main", nil))
	if recorder.Code != http.StatusNotFound {
		t.Error(recorder.Code)
	}
}
