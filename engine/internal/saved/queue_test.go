package saved

import (
	"encoding/json"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// goneServer is an address where nobody answers.
func goneServer(t *testing.T) string {
	o := newOrigin(t, nil)
	o.Close()
	return o.URL
}

func TestAServerThatIsGoneHoldsNoOtherFilmUp(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	m := open(t, t.TempDir(), nil)
	dead := add(t, m, goneServer(t))
	for range mostMissed {
		until(t, m, dead, in(Running)) // It only gives its turn away when it has it.
		id := add(t, m, o.URL)
		until(t, m, id, in(Ready))
		check(t, m, id, o.film)
	}
	// Other films come, so the internet is fine: this one needs another link.
	until(t, m, dead, in(Running))
	id := add(t, m, o.URL)
	until(t, m, id, in(Ready))
	if film := until(t, m, dead, in(Failed)); film.Reason != failLink {
		t.Errorf("the reason is %q", film.Reason)
	}
	if err := m.Resume(dead, o.URL); err != nil {
		t.Fatal(err)
	}
	until(t, m, dead, in(Ready))
	check(t, m, dead, o.film)
}

func TestAServerThatOnlyAnswersIsSilent(t *testing.T) {
	o := newOrigin(t, filmOf(200_000))
	o.do(func(w http.ResponseWriter, r *http.Request, _ int) bool {
		w.Header().Set("Content-Range", "bytes 0-199999/200000")
		w.WriteHeader(http.StatusPartialContent)
		w.(http.Flusher).Flush()
		<-r.Context().Done()
		return true
	})
	m := open(t, t.TempDir(), func(c *Config) { c.times.silent = 20 * time.Millisecond })
	id := add(t, m, o.URL)
	until(t, m, id, func(f Film) bool { return f.Stalled })
	for end := time.Now().Add(300 * time.Millisecond); time.Now().Before(end); time.Sleep(time.Millisecond) {
		if film := m.List("me")[0]; !film.Stalled {
			t.Fatalf("it isn't silent while nothing comes: %+v", film)
		}
	}
	o.do(nil)
	until(t, m, id, in(Ready))
}

// A film that waits for whoever watches another one has no silent server.
func TestAServerThatNobodyAsksIsNotSilent(t *testing.T) {
	o := newOrigin(t, filmOf(200_000))
	var isBusy atomic.Bool
	o.do(func(w http.ResponseWriter, _ *http.Request, count int) bool {
		if count < 5 {
			w.WriteHeader(http.StatusServiceUnavailable)
			return true
		}
		isBusy.Store(true)
		return false
	})
	m := open(t, t.TempDir(), func(c *Config) { c.Busy = isBusy.Load })
	id := add(t, m, o.URL)
	until(t, m, id, func(f Film) bool { return f.Stalled })
	until(t, m, id, func(f Film) bool { return isBusy.Load() && !f.Stalled })
	isBusy.Store(false)
	until(t, m, id, in(Ready))
}

// Without the internet nobody is at fault, so every film goes on when it is back.
func TestNoFilmFailsWithoutTheInternet(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	var isBack atomic.Bool
	m := open(t, t.TempDir(), func(c *Config) {
		c.times.patience = 20 * time.Millisecond
		c.Client = &http.Client{Transport: during(func(r *http.Request) (*http.Response, error) {
			if !isBack.Load() {
				return nil, os.ErrDeadlineExceeded
			}
			return http.DefaultTransport.RoundTrip(r)
		})}
	})
	first, second := add(t, m, o.URL), add(t, m, o.URL)
	time.Sleep(400 * time.Millisecond)
	for _, film := range m.List("me") {
		if film.State != Waiting && film.State != Running {
			t.Fatalf("it is %s", film.State)
		}
	}
	isBack.Store(true)
	until(t, m, first, in(Ready))
	until(t, m, second, in(Ready))
}

type during func(*http.Request) (*http.Response, error)

func (d during) RoundTrip(r *http.Request) (*http.Response, error) { return d(r) }

func TestTakesANewLinkOnItsWay(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	m := open(t, t.TempDir(), nil)
	id := add(t, m, goneServer(t))
	until(t, m, id, func(f Film) bool { return f.Stalled })
	if err := m.Resume(id, ""); err != nil {
		t.Fatal(err)
	}
	if err := m.Resume(id, o.URL); err != nil {
		t.Fatal(err)
	}
	until(t, m, id, in(Ready))
	check(t, m, id, o.film)
}

func TestSilentPicturesHoldNoFilmUp(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	silent := newOrigin(t, nil)
	silent.do(func(_ http.ResponseWriter, r *http.Request, _ int) bool { <-r.Context().Done(); return true })
	m := open(t, t.TempDir(), func(c *Config) { c.times.extra = 5 * time.Second })
	begin := time.Now()
	film, err := m.Add(Wish{Owner: "me", Link: o.URL, About: json.RawMessage("{}"), Pictures: map[string]string{"poster": silent.URL}})
	if err != nil {
		t.Fatal(err)
	}
	until(t, m, film.ID, func(f Film) bool { return f.Size > 0 && f.Done == f.Size })
	if passed := time.Since(begin); passed > 2*time.Second {
		t.Errorf("the film came after %s", passed)
	}
}

func TestSubtitlesThatDidNotComeAreAskedForLater(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	var isBack atomic.Bool
	words := newOrigin(t, []byte("1\n00:00:01,000 --> 00:00:02,000\nHello\n"))
	words.do(func(w http.ResponseWriter, _ *http.Request, _ int) bool {
		if !isBack.Load() {
			http.Error(w, "", http.StatusBadGateway)
		}
		return !isBack.Load()
	})
	folder := t.TempDir()
	m := open(t, folder, nil)
	wish := Wish{Owner: "me", Link: o.URL, About: json.RawMessage("{}")}
	if err := json.Unmarshal([]byte(`[{"lang":"ara","label":"One","link":"`+words.URL+`"}]`), &wish.Subtitles); err != nil {
		t.Fatal(err)
	}
	film, err := m.Add(wish)
	if err != nil {
		t.Fatal(err)
	}
	if film = until(t, m, film.ID, in(Ready)); film.Subtitles[0].Here {
		t.Fatal("it says it has the subtitle")
	}
	m.Close()
	isBack.Store(true)
	m = open(t, folder, nil) // Also after a new start.
	film = until(t, m, film.ID, func(f Film) bool { return f.Subtitles[0].Here })
	if film.State != Ready {
		t.Errorf("it is %s", film.State)
	}
	if data, err := os.ReadFile(m.path(film.ID, itemFile)); err != nil {
		t.Fatal(err)
	} else if text := string(data); strings.Contains(text, words.URL) || strings.Contains(text, o.URL) {
		t.Error("a link is still in the record")
	}
}

func TestAFilmOutlivesItsRecord(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	for name, damage := range map[string]func(path string) error{
		"gone":  os.Remove,
		"empty": func(path string) error { return os.WriteFile(path, nil, 0o600) },
	} {
		t.Run(name, func(t *testing.T) {
			folder := t.TempDir()
			m := open(t, folder, nil)
			id := add(t, m, o.URL)
			until(t, m, id, in(Ready))
			m.Close()
			if err := damage(m.path(id, itemFile)); err != nil {
				t.Fatal(err)
			}
			m = open(t, folder, nil)
			until(t, m, id, in(Ready))
			check(t, m, id, o.film)
			m.Close()
			// Both of them: the app can't show the film, and deletes nothing.
			for _, file := range []string{itemFile, copyFile} {
				if err := damage(m.path(id, file)); err != nil {
					t.Fatal(err)
				}
			}
			m = open(t, folder, nil)
			check(t, m, id, o.film)
		})
	}
}

func TestARemovedFilmNeverComesBack(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	folder := t.TempDir()
	m := open(t, folder, nil)
	id := add(t, m, o.URL)
	until(t, m, id, in(Ready))
	// Somebody still reads all of it, and Windows deletes no such file.
	var held []*os.File
	for _, name := range []string{filmFile, itemFile} {
		file, err := os.Open(m.path(id, name))
		if err != nil {
			t.Fatal(err)
		}
		held = append(held, file)
	}
	if err := m.Remove(id); err != nil {
		t.Fatal(err)
	}
	m.Close()
	m = open(t, folder, nil)
	if films := m.List("me"); len(films) != 0 {
		t.Fatalf("it is back: %+v", films)
	}
	for _, file := range held {
		file.Close()
	}
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(5 * time.Millisecond) {
		if left, _ := os.ReadDir(folder); len(left) == 0 {
			return
		}
	}
	t.Error("its files are still there")
}

func TestFilmsGoWithTheirOwner(t *testing.T) {
	folder := t.TempDir()
	names := func(m *Manager, owner string) (ids []string) {
		for _, film := range m.List(owner) {
			ids = append(ids, film.ID)
		}
		return ids
	}
	m := open(t, folder, nil)
	one, two := add(t, m, "http://127.0.0.1:1/one"), add(t, m, "http://127.0.0.1:1/two")
	if err := m.Give("me", "guest"); err != nil {
		t.Fatal(err)
	}
	m.Close()
	m = open(t, folder, nil)
	if got := names(m, "guest"); len(got) != 2 || !slices.Contains(got, one) || !slices.Contains(got, two) || len(names(m, "me")) != 0 {
		t.Fatalf("the guest has %v, and I still have %v", got, names(m, "me"))
	}
	if m.Give("guest", "guest") == nil || m.Give("", "guest") == nil {
		t.Error("a change that is none was taken")
	}
	if err := m.Give("somebody", ""); err != nil || len(names(m, "guest")) != 2 {
		t.Errorf("the films of another person went: %v", err)
	}
	if err := m.Give("guest", ""); err != nil {
		t.Fatal(err)
	}
	m.Close()
	if got := names(open(t, folder, nil), "guest"); len(got) != 0 {
		t.Errorf("%v came back", got)
	}
}
