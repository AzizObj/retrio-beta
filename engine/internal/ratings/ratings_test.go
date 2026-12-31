package ratings

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/account"
)

const month = 30 * 24 * 3600

// mdblist is one that lives in the test.
type mdblist struct {
	*httptest.Server
	t *testing.T

	mu      sync.Mutex
	waits   []string // What the questions for the tokens get before the person has said yes.
	page    string
	whole   string
	access  string
	refresh string
	numbers int
	next    int    // What the next question about a title gets instead.
	common  string // The key of the app that counts here.
	asked   []string
}

func newMdblist(t *testing.T) *mdblist {
	m := &mdblist{t: t, page: "https://mdblist.com/oauth/device/", whole: "https://mdblist.com/oauth/device/?user_code=WDJB-MJHT"}
	m.Server = httptest.NewServer(http.HandlerFunc(m.serve))
	t.Cleanup(m.Close)
	return m
}

func (m *mdblist) serve(w http.ResponseWriter, r *http.Request) {
	_ = r.ParseForm()
	m.mu.Lock()
	defer m.mu.Unlock()
	m.asked = append(m.asked, r.URL.Path)
	no := func(status int, reason string) {
		w.WriteHeader(status)
		_, _ = fmt.Fprintf(w, `{"error":%q}`, reason)
	}
	give := func() {
		m.numbers++
		m.access, m.refresh = fmt.Sprintf("access-%d", m.numbers), fmt.Sprintf("refresh-%d", m.numbers)
		_ = json.NewEncoder(w).Encode(map[string]any{"access_token": m.access, "refresh_token": m.refresh, "expires_in": month, "token_type": "Bearer"})
	}
	if strings.HasPrefix(r.URL.Path, "/oauth/") {
		if r.Method != http.MethodPost || r.PostForm.Get("client_id") != "app" || r.PostForm.Has("client_secret") {
			m.t.Errorf("%s: a wrong form: %v", r.URL.Path, r.PostForm)
		}
	} else if key := r.URL.Query().Get("apikey"); key != "" {
		if key != m.common || r.Header.Get("Authorization") != "" {
			no(http.StatusForbidden, "Invalid API key!")
			return
		}
	} else if r.Header.Get("Authorization") != "Bearer "+m.access || m.access == "" {
		no(http.StatusUnauthorized, "")
		return
	}
	switch r.URL.Path {
	case "/oauth/device-authorization/":
		_ = json.NewEncoder(w).Encode(map[string]any{
			"device_code": "device", "user_code": "WDJB-MJHT", "verification_uri": m.page, "verification_uri_complete": m.whole, "expires_in": 300, "interval": 5,
		})
	case "/oauth/token/":
		switch {
		case r.PostForm.Get("grant_type") == "refresh_token":
			if r.PostForm.Get("refresh_token") != m.refresh {
				no(http.StatusBadRequest, "invalid_grant")
				return
			}
			give()
		case r.PostForm.Get("device_code") != "device":
			no(http.StatusBadRequest, "invalid_request")
		case len(m.waits) > 0:
			reason := m.waits[0]
			m.waits = m.waits[1:]
			no(http.StatusBadRequest, reason)
		default:
			give()
		}
	case "/oauth/revoke_token/":
		if r.PostForm.Get("token") == m.access {
			m.access, m.refresh = "", ""
		}
	case "/user":
		_, _ = w.Write([]byte(`{"username":"somebody","api_requests":1000,"api_requests_count":17,"email":"private"}`))
	default:
		if status := m.next; status != 0 {
			m.next = 0
			w.Header().Set("Retry-After", "90")
			no(status, "Daily API limit exceeded!")
			return
		}
		_, _ = w.Write([]byte(`{"title":"The General","ratings":[{"source":"imdb","value":8.1}]}`))
	}
}

func (m *mdblist) with(change func()) {
	m.mu.Lock()
	defer m.mu.Unlock()
	change()
}

type app struct {
	*Ratings
	t      *testing.T
	m      *mdblist
	folder string
	mu     sync.Mutex
	at     time.Time
	slept  []time.Duration
}

var secret = bytes.Repeat([]byte{7}, 32)

func start(t *testing.T, m *mdblist, folder string) *app {
	a := &app{t: t, m: m, folder: folder, at: time.Date(2026, 12, 30, 20, 0, 0, 0, time.UTC)}
	now := func() time.Time {
		a.mu.Lock()
		defer a.mu.Unlock()
		return a.at
	}
	sleep := func(ctx context.Context, d time.Duration) bool {
		a.mu.Lock()
		a.slept = append(a.slept, d)
		a.mu.Unlock()
		return account.Sleep(ctx, time.Millisecond)
	}
	a.Ratings = open(&site{"app", m.URL, account.NewClient()}, folder, secret, now, sleep)
	t.Cleanup(a.Close)
	return a
}

func (a *app) send(method, path string) (int, string, http.Header) {
	recorder := httptest.NewRecorder()
	a.Before(http.NotFoundHandler()).ServeHTTP(recorder, httptest.NewRequest(method, path, nil))
	body := recorder.Body.String()
	for _, hidden := range []string{"access-", "refresh-", "private", commonKey} {
		if strings.Contains(body, hidden) {
			a.t.Errorf("%s gives away %q: %s", path, hidden, body)
		}
	}
	return recorder.Code, body, recorder.Header()
}

func (a *app) state() account.Status {
	var s account.Status
	_, body, _ := a.send("GET", "/ratings/account")
	if err := json.Unmarshal([]byte(body), &s); err != nil {
		a.t.Fatal(err)
	}
	return s
}

func (a *app) until(state string) {
	a.t.Helper()
	for range 400 {
		if a.state().State == state {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	a.t.Fatalf("it is never %q", state)
}

func connected(t *testing.T) *app {
	a := start(t, newMdblist(t), t.TempDir())
	if code, _, _ := a.send("POST", "/ratings/connect"); code != http.StatusOK {
		t.Fatal(code)
	}
	a.until("on")
	return a
}

func TestConnectsWhenThePersonSaysYes(t *testing.T) {
	m := newMdblist(t)
	m.waits = []string{"authorization_pending", "slow_down", "authorization_pending"}
	a := start(t, m, t.TempDir())
	_, body, _ := a.send("POST", "/ratings/connect")
	if !strings.Contains(body, `"code":"WDJB-MJHT"`) || !strings.Contains(body, "?user_code=WDJB-MJHT") {
		t.Errorf("the person can't go on with %s", body)
	}
	a.until("on")
	if got := a.state(); got.Name != "somebody" || got.Code != "" {
		t.Errorf("%+v", got)
	}
	want := []time.Duration{5 * time.Second, 5 * time.Second, 10 * time.Second, 10 * time.Second}
	if !slices.Equal(a.slept, want) {
		t.Errorf("waited %v, not %v", a.slept, want)
	}
}

func TestStopsWhenThePersonSaysNo(t *testing.T) {
	for _, reason := range []string{"access_denied", "expired_token", "invalid_client"} {
		m := newMdblist(t)
		m.waits = []string{reason}
		a := start(t, m, t.TempDir())
		a.send("POST", "/ratings/connect")
		a.until("off")
		if len(a.slept) != 1 {
			t.Errorf("%s: it asked %d times", reason, len(a.slept))
		}
	}
}

func TestOpensOnlyPagesOfMDBList(t *testing.T) {
	for _, c := range []struct{ page, whole, want string }{
		{"https://mdblist.com/oauth/device/", "https://evil.example/?user_code=1", "https://mdblist.com/oauth/device/"},
		{"https://mdblist.com/oauth/device/", "", "https://mdblist.com/oauth/device/"},
		{"https://notmdblist.com/", "http://mdblist.com/", ""},
	} {
		m := newMdblist(t)
		m.page, m.whole, m.waits = c.page, c.whole, slices.Repeat([]string{"authorization_pending"}, 1000)
		a := start(t, m, t.TempDir())
		code, _, _ := a.send("POST", "/ratings/connect")
		if (code == http.StatusOK) != (c.want != "") || a.state().URL != c.want {
			t.Errorf("%+v: %d, %q", c, code, a.state().URL)
		}
	}
}

func TestGivesScores(t *testing.T) {
	a := connected(t)
	for _, path := range []string{"/ratings/movie/tt0017925", "/ratings/show/tt0944947"} {
		if code, body, _ := a.send("GET", path); code != http.StatusOK || !strings.Contains(body, `"value":8.1`) {
			t.Errorf("%s: %d %s", path, code, body)
		}
	}
	if !slices.Contains(a.m.asked, "/imdb/show/tt0944947") {
		t.Errorf("asked %v", a.m.asked)
	}
	if _, body, _ := a.send("GET", "/ratings/used"); strings.TrimSpace(body) != `{"limit":1000,"used":17}` {
		t.Errorf("used: %s", body)
	}
}

func TestTellsWhyThereAreNoScores(t *testing.T) {
	a := connected(t)
	for theirs, ours := range map[int]int{404: 404, 429: 429, 500: 502, 403: 502} {
		a.m.with(func() { a.m.next = theirs })
		code, _, header := a.send("GET", "/ratings/movie/tt0017925")
		if code != ours {
			t.Errorf("%d became %d, not %d", theirs, code, ours)
		}
		if wait := header.Get("Retry-After"); (theirs == 429) != (wait == "90") {
			t.Errorf("%d: wait %q", theirs, wait)
		}
	}
	a.m.Close()
	if code, _, _ := a.send("GET", "/ratings/movie/tt0017925"); code != http.StatusBadGateway {
		t.Errorf("without internet: %d", code)
	}
	if a.state().State != "on" {
		t.Error("a bad answer ended the connection")
	}
}

func TestChangesTheTokensInTime(t *testing.T) {
	a := connected(t)
	a.mu.Lock()
	a.at = a.at.Add(29*24*time.Hour + time.Minute)
	a.mu.Unlock()
	if code, _, _ := a.send("GET", "/ratings/movie/tt0017925"); code != http.StatusOK || a.m.numbers != 2 {
		t.Errorf("%d with token %d", code, a.m.numbers)
	}
	// The site ended the token early.
	a.m.with(func() { a.m.access = "another" })
	if code, _, _ := a.send("GET", "/ratings/movie/tt0017925"); code != http.StatusOK || a.m.numbers != 3 {
		t.Errorf("%d with token %d", code, a.m.numbers)
	}
	// The person ended the connection at the site.
	a.m.with(func() { a.m.access, a.m.refresh = "", "" })
	if code, _, _ := a.send("GET", "/ratings/movie/tt0017925"); code != http.StatusConflict {
		t.Errorf("%d", code)
	}
	if a.state().State != "again" {
		t.Errorf("%+v", a.state())
	}
}

func TestStaysAndLeaves(t *testing.T) {
	first := connected(t)
	path := filepath.Join(first.folder, file)
	kept, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, word := range []string{"access", "refresh", "somebody"} {
		if bytes.Contains(kept, []byte(word)) {
			t.Errorf("anybody can read %q on the disk", word)
		}
	}
	first.Close()

	a := start(t, first.m, first.folder)
	if got := a.state(); got.State != "on" || got.Name != "somebody" {
		t.Fatalf("after a new start: %+v", got)
	}
	if code, _, _ := a.send("POST", "/ratings/leave"); code != http.StatusOK || a.state().State != "off" {
		t.Errorf("%d %+v", code, a.state())
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Error("the file is still there")
	}
	a.work.Wait()
	if a.m.access != "" {
		t.Error("MDBList doesn't know that it is over")
	}
	if code, _, _ := a.send("GET", "/ratings/movie/tt0017925"); code != http.StatusConflict {
		t.Errorf("%d", code)
	}
}

func TestStartsAfresh(t *testing.T) {
	folder := t.TempDir()
	if err := os.WriteFile(filepath.Join(folder, file), []byte("broken"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := start(t, newMdblist(t), folder).state(); got.State != "off" {
		t.Errorf("%+v", got)
	}
}

func TestAnswersNothingElse(t *testing.T) {
	a := connected(t)
	for _, c := range [][2]string{
		{"GET", "/ratings/"}, {"GET", "/ratings/connect"}, {"GET", "/ratings/leave"}, {"POST", "/ratings/account"}, {"POST", "/ratings/movie/tt1"},
		{"GET", "/ratings/movie/1"}, {"GET", "/ratings/any/tt1"}, {"GET", "/ratings/movie/tt1/../../user"}, {"GET", "/ratings/movie/tt1%3Fa=1"}, {"GET", "/ratings/user"},
	} {
		if code, _, _ := a.send(c[0], c[1]); code != http.StatusNotFound {
			t.Errorf("%s %s: %d", c[0], c[1], code)
		}
	}
	none := New("", t.TempDir(), secret)
	defer none.Close()
	recorder := httptest.NewRecorder()
	none.Before(http.NotFoundHandler()).ServeHTTP(recorder, httptest.NewRequest("GET", "/ratings/account", nil))
	if recorder.Code != http.StatusNotFound {
		t.Errorf("without a number of the app: %d", recorder.Code)
	}
}
