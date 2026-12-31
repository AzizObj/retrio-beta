// Package ratings gets the scores of films from MDBList, with the free account that the person connects, once for the device.
// Without one it takes the key of the app itself, in a version that has one. The page of the app gets scores, and never what
// opens an account.
package ratings

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/account"
	"github.com/rivulet-kodi/rivulet-engine/internal/locked"
)

const (
	// Route is the first part of every address here.
	Route = "ratings"

	lockUse = "retrio ratings 1"
	file    = "ratings.account"
)

var title = regexp.MustCompile(`^(movie|show)/tt[0-9]{1,12}$`)

type Ratings struct {
	site    *site
	path    string
	lock    locked.Lock
	account *account.Account
	common  *common

	life   context.Context
	finish context.CancelFunc
	work   sync.WaitGroup

	mu   sync.Mutex
	kept account.Kept
}

func New(client, folder string, secret []byte) *Ratings {
	r := open(&site{client, theirs, account.NewClient()}, folder, secret, time.Now, account.Sleep)
	r.common = newCommon(builtInKey)
	return r
}

func open(from *site, folder string, secret []byte, now func() time.Time, sleep func(context.Context, time.Duration) bool) *Ratings {
	life, finish := context.WithCancel(context.Background())
	r := &Ratings{site: from, path: filepath.Join(folder, file), lock: locked.With(secret, lockUse), common: newCommon(""), life: life, finish: finish}
	if closed, err := os.ReadFile(r.path); err == nil {
		if data, err := r.lock.Open(closed); err == nil && json.Unmarshal(data, &r.kept) != nil {
			r.kept = account.Kept{}
		}
	}
	r.account = account.New(account.Config{
		Site: from, Kept: &r.kept, Lock: &r.mu, Save: r.save, Joined: func(bool) {}, Forget: r.forget,
		Life: life, Work: &r.work, Now: now, Sleep: sleep,
	})
	return r
}

func (r *Ratings) Close() {
	r.finish()
	r.work.Wait()
}

func (r *Ratings) save() error {
	data, err := json.Marshal(r.kept)
	if err != nil {
		return err
	}
	closed, err := r.lock.Close(data)
	if err != nil {
		return err
	}
	return locked.WriteWhole(r.path, closed, true)
}

func (r *Ratings) forget() error {
	if err := os.Remove(r.path); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

func (r *Ratings) use(ask func(token string) error) error {
	r.mu.Lock()
	turn := r.account.Turn()
	r.mu.Unlock()
	return r.account.Use(turn, ask)
}

// Before answers what is asked about scores, and leaves the rest to next.
func (r *Ratings) Before(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		what, isOurs := strings.CutPrefix(request.URL.Path, "/"+Route+"/")
		if !isOurs {
			next.ServeHTTP(w, request)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		// A key that is refused by now still gets an answer, so that the page stops asking.
		if r.site.client == "" && (r.common.key == "" || !needsNoAccount(what)) {
			http.NotFound(w, request)
			return
		}
		r.serve(what, w, request)
	})
}

func needsNoAccount(what string) bool { return what == "account" || title.MatchString(what) }

// scores asks with the account of the person, and with the key of the app where there is none that works.
func (r *Ratings) scores(ctx context.Context, what string) (scores []byte, err error) {
	err = r.use(func(token string) (err error) {
		scores, err = r.site.get(ctx, "/imdb/"+what, token)
		return err
	})
	if isRefused(err) && r.common.works() {
		return r.common.get(ctx, r.site, "/imdb/"+what)
	}
	return scores, err
}

func isRefused(err error) bool {
	return errors.Is(err, account.ErrAgain) || errors.Is(err, account.ErrRefused)
}

// status is what the page may know. The state is "none" in a version that has no account to offer.
type status struct {
	account.Status
	Shared bool `json:"shared,omitempty"` // There are scores without an account too.
}

func (r *Ratings) serve(what string, w http.ResponseWriter, request *http.Request) {
	isRead := request.Method == http.MethodGet || request.Method == http.MethodHead
	switch {
	case what == "account" && isRead:
	case what == "connect" && request.Method == http.MethodPost:
		if r.account.Connect(request.Context()) != nil {
			http.Error(w, "MDBList doesn't answer", http.StatusBadGateway)
			return
		}
	case what == "leave" && request.Method == http.MethodPost:
		if r.account.Leave() != nil {
			http.Error(w, "the connection can't be deleted", http.StatusInternalServerError)
			return
		}
	case what == "used" && isRead:
		var who user
		err := r.use(func(token string) (err error) {
			who, err = r.site.user(request.Context(), token)
			return err
		})
		if err != nil {
			refuse(w, err)
			return
		}
		answer(w, map[string]int{"used": who.Used, "limit": who.Limit})
		return
	case title.MatchString(what) && isRead:
		scores, err := r.scores(request.Context(), what)
		if err == nil && !json.Valid(scores) {
			err = account.ErrNonsense
		}
		if err != nil {
			refuse(w, err)
			return
		}
		answer(w, json.RawMessage(scores))
		return
	default:
		http.NotFound(w, request)
		return
	}
	r.mu.Lock()
	now := status{r.account.Status(), r.common.works()}
	r.mu.Unlock()
	if r.site.client == "" {
		now.State = "none"
	}
	answer(w, now)
}

func answer(w http.ResponseWriter, what any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(what)
}

// refuse tells the page what to do about it: connect, wait, or show nothing for this title.
func refuse(w http.ResponseWriter, err error) {
	var no *account.Refusal
	switch {
	case isRefused(err):
		http.Error(w, "not connected", http.StatusConflict)
	case errors.As(err, &no) && no.Status == http.StatusTooManyRequests:
		w.Header().Set("Retry-After", strconv.Itoa(int(no.Wait/time.Second)))
		http.Error(w, "too many requests", http.StatusTooManyRequests)
	case account.StatusOf(err) == http.StatusNotFound:
		http.Error(w, "no such title", http.StatusNotFound)
	default:
		http.Error(w, "MDBList doesn't answer", http.StatusBadGateway)
	}
}
