// Package trakt tells Trakt what a person watches, if they connected their account. What can't be sent waits on the disk.
// The page of the app never gets anything that opens the account.
package trakt

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/account"
	"github.com/rivulet-kodi/rivulet-engine/internal/locked"
)

const (
	// Route is the first part of every address here: /trakt/{person}/{what}.
	Route = "trakt"

	lockUse  = "retrio trakt 1"
	ending   = ".trakt"
	maxAsked = 4 << 10
	// More than anybody has. A page that goes wrong doesn't fill the disk.
	maxPeople = 50
)

// Everybody who uses the app on this device has a name for programs. The first person is "main", and a profile of an
// account at Stremio has 24 letters.
var personID = regexp.MustCompile(`^(main|[0-9a-f]{24}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$`)

type Trakt struct {
	ask    *caller
	folder string
	secret []byte
	find   Finder
	now    func() time.Time
	sleep  func(context.Context, time.Duration) bool // It is false if there is no time left.

	life   context.Context
	finish context.CancelFunc
	work   sync.WaitGroup

	mu     sync.Mutex
	people map[string]*person
}

// New goes on with what waits on the disk. Without the number of the app at Trakt there is nothing to connect with.
func New(client, folder string, secret []byte, find Finder) *Trakt {
	t := prepare(newCaller(client, theirSignIn, theirAPI), folder, secret, find)
	t.start()
	return t
}

func prepare(ask *caller, folder string, secret []byte, find Finder) *Trakt {
	life, finish := context.WithCancel(context.Background())
	return &Trakt{
		ask: ask, folder: filepath.Join(folder, Route), secret: secret, find: find,
		now: time.Now, sleep: account.Sleep, life: life, finish: finish, people: map[string]*person{},
	}
}

func (t *Trakt) start() {
	if t.ask.client == "" {
		return
	}
	files, _ := filepath.Glob(filepath.Join(t.folder, "*"+ending))
	for _, file := range files {
		t.person(strings.TrimSuffix(filepath.Base(file), ending))
	}
}

// Close leaves what was not sent for the next time.
func (t *Trakt) Close() {
	t.finish()
	t.work.Wait()
}

func (t *Trakt) person(id string) *person {
	t.mu.Lock()
	defer t.mu.Unlock()
	if p := t.people[id]; p != nil {
		return p
	}
	if !personID.MatchString(id) || len(t.people) >= maxPeople || os.MkdirAll(t.folder, 0o700) != nil {
		return nil
	}
	// The name is part of the lock: the file of one person doesn't open for another.
	p := t.open(filepath.Join(t.folder, id+ending), locked.With(t.secret, lockUse+" "+id))
	t.people[id] = p
	t.work.Go(p.run)
	return p
}

// Before answers what is asked about Trakt, and leaves the rest to next.
func (t *Trakt) Before(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rest, isOurs := strings.CutPrefix(r.URL.Path, "/"+Route+"/")
		if !isOurs {
			next.ServeHTTP(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		if t.ask.client == "" {
			http.NotFound(w, r)
			return
		}
		id, what, _ := strings.Cut(rest, "/")
		p := t.person(id)
		if p == nil {
			http.NotFound(w, r)
			return
		}
		t.serve(p, what, w, r)
	})
}

func (t *Trakt) serve(p *person, what string, w http.ResponseWriter, r *http.Request) {
	isRead := r.Method == http.MethodGet || r.Method == http.MethodHead
	switch {
	case what == "" && isRead:
	case what == "connect" && r.Method == http.MethodPost:
		if p.account.Connect(r.Context()) != nil {
			http.Error(w, "Trakt doesn't answer", http.StatusBadGateway)
			return
		}
	case what == "leave" && r.Method == http.MethodPost:
		if p.account.Leave() != nil {
			http.Error(w, "the connection can't be deleted", http.StatusInternalServerError)
			return
		}
	case what == "watch" && r.Method == http.MethodPost:
		var heard watch
		if json.NewDecoder(io.LimitReader(r.Body, maxAsked)).Decode(&heard) != nil || !heard.makesSense() {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		if p.hear(heard) != nil {
			http.Error(w, "it can't be kept on the disk", http.StatusInsufficientStorage)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	default:
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(p.status())
}
