package saved

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

// Some servers give small parts, whatever they are asked for, and don't say how large the whole is.
func TestAPartOfTheLastPartIsNotTheEnd(t *testing.T) {
	const part = overlap
	o := newOrigin(t, filmOf(5*part+100))
	o.do(func(w http.ResponseWriter, r *http.Request, _ int) bool {
		from := start(r)
		if from >= len(o.film) {
			w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
			return true
		}
		to := min(len(o.film), from+part)
		w.Header().Set("Content-Type", "video/x-matroska")
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/*", from, to-1))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(o.film[from:to])
		return true
	})
	m := open(t, t.TempDir(), nil)
	id := add(t, m, o.URL)
	until(t, m, id, in(Ready))
	check(t, m, id, o.film)
}

// A server that answers and gives nothing keeps its turn from nobody.
func TestAnAnswerWithoutAFilmIsNoTurn(t *testing.T) {
	empty := newOrigin(t, filmOf(1<<20))
	empty.do(func(w http.ResponseWriter, r *http.Request, _ int) bool {
		empty.send(w, start(r), 0)
		panic(http.ErrAbortHandler)
	})
	var isBack atomic.Bool
	o := newOrigin(t, filmOf(1<<20))
	o.do(func(http.ResponseWriter, *http.Request, int) bool {
		if !isBack.Load() {
			panic(http.ErrAbortHandler)
		}
		return false
	})
	m := open(t, t.TempDir(), func(c *Config) { c.times.patience = 30 * time.Millisecond })
	add(t, m, empty.URL)
	second := add(t, m, o.URL)
	time.Sleep(300 * time.Millisecond)
	isBack.Store(true)
	until(t, m, second, in(Ready))
}

func TestTheOldLinkCanNotFailTheNewOne(t *testing.T) {
	isAsked, goOn := make(chan struct{}), make(chan struct{})
	old := newOrigin(t, nil)
	old.do(func(w http.ResponseWriter, r *http.Request, count int) bool {
		if count == 1 {
			close(isAsked)
		}
		select {
		case <-goOn:
		case <-r.Context().Done():
		}
		w.WriteHeader(http.StatusForbidden)
		return true
	})
	o := newOrigin(t, filmOf(1<<20))
	m := open(t, t.TempDir(), func(c *Config) { c.times.silent = 10 * time.Second })
	id := add(t, m, old.URL)
	<-isAsked
	if err := m.Resume(id, o.URL); err != nil {
		t.Fatal(err)
	}
	close(goOn)
	film := until(t, m, id, func(f Film) bool { return f.State == Ready || f.State == Failed })
	if film.State != Ready {
		t.Fatalf("it is %s: %s", film.State, film.Reason)
	}
	check(t, m, id, o.film)
}

func TestSilentSubtitlesHoldNothingUp(t *testing.T) {
	silent := newOrigin(t, nil)
	silent.do(func(_ http.ResponseWriter, r *http.Request, _ int) bool {
		<-r.Context().Done()
		return true
	})
	o := newOrigin(t, filmOf(1<<20))
	m := open(t, t.TempDir(), func(c *Config) { c.times.extra = 200 * time.Millisecond })
	wish := Wish{Owner: "me", Link: o.URL, About: json.RawMessage(`{}`)}
	for i := range mostExtras {
		wish.Subtitles = append(wish.Subtitles, struct {
			Lang  string `json:"lang"`
			Label string `json:"label"`
			Link  string `json:"link"`
		}{Lang: "eng", Link: fmt.Sprintf("%s/%d", silent.URL, i)})
	}
	film, err := m.Add(wish)
	if err != nil {
		t.Fatal(err)
	}
	began := time.Now()
	until(t, m, film.ID, in(Ready))
	next := add(t, m, o.URL)
	until(t, m, next, in(Ready))
	if took := time.Since(began); took > 1500*time.Millisecond { // Ten rounds of four would be two seconds, and twice that.
		t.Errorf("it took %v", took)
	}
}

// What the person deleted stays deleted, even when the computer goes off in that moment.
func TestADeletedFilmNeverComesBack(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	hold := make(chan struct{})
	o.do(func(_ http.ResponseWriter, _ *http.Request, _ int) bool { <-hold; return false })
	folder := t.TempDir()
	m := open(t, folder, func(c *Config) { c.times.silent = 10 * time.Second })
	id := add(t, m, o.URL)
	until(t, m, id, in(Running))
	m.mu.Lock() // The worker can't clean up.
	r := m.films[id]
	m.remove(r)
	if _, err := os.Stat(m.path(id, goneFile)); err != nil {
		t.Error("nothing says that it has to go")
	}
	m.mu.Unlock()
	close(hold)
	for end := time.Now().Add(5 * time.Second); ; time.Sleep(5 * time.Millisecond) {
		if _, err := os.Stat(filepath.Join(folder, id)); errors.Is(err, os.ErrNotExist) {
			break
		}
		if time.Now().After(end) {
			t.Fatal("it is still there")
		}
	}
}

func TestDeletesAllOnlyWhenItIsSaid(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	m := open(t, t.TempDir(), nil)
	id := add(t, m, o.URL)
	until(t, m, id, in(Ready))
	for _, body := range []string{`{"owner":"me"}`, `{"owner":"me","to":null}`} {
		if _, err := actions["give"](m, []byte(body)); err == nil {
			t.Errorf("%s is taken", body)
		}
	}
	if len(m.List("me")) != 1 {
		t.Fatal("the film is gone")
	}
	if _, err := actions["give"](m, []byte(`{"owner":"me","to":""}`)); err != nil || len(m.List("me")) != 0 {
		t.Errorf("it stays: %v", err)
	}
}

// The first record is what counts. Without a copy of it nothing is undone.
func TestAFilmChangesHandsWithoutACopy(t *testing.T) {
	o := newOrigin(t, filmOf(1<<20))
	folder := t.TempDir()
	m := open(t, folder, nil)
	id := add(t, m, o.URL)
	until(t, m, id, in(Ready))
	if err := os.Remove(m.path(id, copyFile)); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(m.path(id, copyFile, "in the way"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := m.Give("me", "you"); err != nil {
		t.Fatal(err)
	}
	if len(m.List("me")) != 0 || len(m.List("you")) != 1 {
		t.Error("it has not changed hands")
	}
	m.Close()
	if again := open(t, folder, nil); len(again.List("you")) != 1 {
		t.Error("the next start knows it differently")
	}
}
