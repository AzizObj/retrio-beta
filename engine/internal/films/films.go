// Package films gives the app films and series: the lists, the search, the pages, the episodes and what is new, all of it from
// TMDB, in the shape of a Stremio add-on, so the core of the app reads them like any other add-on.
//
// A title is known by its number at IMDb, because every other add-on asks for streams and subtitles with that one. What has
// none is left out.
package films

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/sync/singleflight"
	"golang.org/x/time/rate"

	"github.com/rivulet-kodi/rivulet-engine/internal/gateway"
	"github.com/rivulet-kodi/rivulet-engine/internal/locked"
)

// The key was locked for this from the first day on.
const lockUse = "retrio films.key 1"

const (
	// Path is where all of this answers.
	Path = "/films"

	tmdbAddress = "https://api.themoviedb.org/3"

	// TMDB takes about 50 requests in a second from one address.
	requestsPerSecond = 35
	requestsAtOnce    = 10
	// So many of them are for lists, so that a page never waits behind the hundreds of titles that Home shows, and so many
	// for what nobody looks at yet.
	listsPerSecond = 20
	quietPerSecond = 8
	maxKeyRequest  = 4 << 10
)

var (
	errNotHere = errors.New("nothing here")
	errNoKey   = errors.New("there is no key of TMDB")
	imdbID     = regexp.MustCompile(`^tt[0-9]{5,10}$`)
	tmdbID     = regexp.MustCompile(`^[1-9][0-9]{0,9}$`)
)

// The longest the app waits: for a page, for a list with all of its titles, and for what is about a hundred series. What
// comes later is kept for the next time.
type waits struct{ page, list, many time.Duration }

// Films answers with the key of the person who uses the app, with the one of the app itself, or through our server. An answer that was
// kept is given without a key as well, and without a connection.
type Films struct {
	client  *http.Client
	tmdb    string
	server  string // Ours. Empty when there is none.
	limit   *rate.Limiter
	lists   *rate.Limiter
	quiet   *rate.Limiter
	key     *key
	common  *key // The one of the app itself. It is empty in a build without one.
	store   store
	flights singleflight.Group
	ctx     context.Context
	stop    context.CancelFunc
	work    sync.WaitGroup

	away away
	// The clock of this computer is so far from the time that no site can be trusted.
	clock atomic.Bool
	wait  waits

	mu   sync.Mutex
	open map[string]*list
	turn int
}

// New keeps the key and the answers in a folder. The key is locked with the secret, or by the system without one.
func New(folder string, secret []byte) *Films {
	ctx, stop := context.WithCancel(context.Background())
	f := &Films{
		ctx: ctx, stop: stop,
		client: &http.Client{
			Transport: gateway.Wrap(http.DefaultTransport.(*http.Transport).Clone(), false),
			Timeout:   8 * time.Second,
			// A question has the key in it, so it goes nowhere else.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		tmdb: tmdbAddress, server: ourServer,
		limit:  rate.NewLimiter(requestsPerSecond, requestsAtOnce),
		lists:  rate.NewLimiter(listsPerSecond, listsPerSecond),
		quiet:  rate.NewLimiter(quietPerSecond, quietPerSecond),
		key:    openKey(filepath.Join(folder, "films.key"), locked.WithOld(secret, lockUse)),
		common: commonKey(builtInKey),
		store:  store{filepath.Join(folder, "films")},
		wait:   waits{page: 10 * time.Second, list: 15 * time.Second, many: 40 * time.Second},
		open:   map[string]*list{},
	}
	f.work.Go(f.store.tidy)
	return f
}

// Close cancels even the answers that were being kept for the next visit.
func (f *Films) Close() {
	f.stop()
	f.work.Wait()
	f.client.CloseIdleConnections()
}

// Before returns a handler that takes what is for it, and leaves the rest to next.
func (f *Films) Before(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == Path || strings.HasPrefix(r.URL.Path, Path+"/") {
			f.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ServeHTTP answers
//
//	GET  /films                                        whether films can be asked for, whether the key of the person is there, and
//	                                                   whether TMDB refused it and nobody else answers, and whether the clock
//	                                                   of this computer is wrong
//	POST /films/key                                    {"key": "…"}, or an empty one to forget it
//	GET  /films/{language}/meta/{type}/{id}.json
//	GET  /films/{language}/catalog/{type}/{id}[/{extra}].json
//	GET  /films/{language}/names/{type}/{id},{id}….json  the names, posters and texts in that language, where there are any
//	GET  /films/{language}/number/{type}/{number}.json   the number at IMDb of a number at TMDB
//	GET  /films/{language}/feed.json                   the best known names, for what the search proposes
//
// Whatever goes wrong is an error and never an empty list: the app keeps an empty list, and asks again after an error.
func (f *Films) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store") // The answers are kept here, and the language may change.
	parts := strings.Split(strings.TrimPrefix(strings.TrimPrefix(r.URL.EscapedPath(), Path), "/"), "/")
	if r.Method == http.MethodPost {
		if len(parts) == 1 && parts[0] == "key" {
			f.takeKey(w, r)
			return
		}
		http.NotFound(w, r)
		return
	}
	if len(parts) == 1 && parts[0] == "" {
		_, err := f.source()
		send(w, map[string]bool{"ready": !errors.Is(err, errNoKey), "own": f.key.get() != "", "refused": errors.Is(err, errRefused), "clock": f.clock.Load()})
		return
	}
	answer, err := f.answer(r.Context(), parts)
	switch {
	case errors.Is(err, errNotHere):
		http.NotFound(w, r)
	case errors.Is(err, errNoKey), errors.Is(err, errRefused):
		http.Error(w, "TMDB needs a key", http.StatusForbidden)
	case err != nil:
		http.Error(w, "TMDB doesn't answer", http.StatusBadGateway)
	default:
		send(w, answer)
	}
}

func (f *Films) answer(ctx context.Context, parts []string) (any, error) {
	last := len(parts) - 1
	name, isJSON := strings.CutSuffix(parts[last], ".json")
	language := parts[0]
	if !isJSON || language != "en" && language != "ar" {
		return nil, errNotHere
	}
	parts[last] = name
	if len(parts) == 2 && name == "feed" {
		return within(ctx, f.wait.many, f.feed)
	}
	if len(parts) != 4 && len(parts) != 5 || parts[2] != "movie" && parts[2] != "series" {
		return nil, errNotHere
	}
	resource, kind, id, more := parts[1], parts[2], parts[3], ""
	if len(parts) == 5 {
		if more = parts[4]; resource != "catalog" {
			return nil, errNotHere
		}
	}
	switch resource {
	case "names":
		return within(ctx, f.wait.page, func(ctx context.Context) (any, error) { return f.words(ctx, kind, id, language) })
	case "number":
		return within(ctx, f.wait.page, func(ctx context.Context) (any, error) {
			imdb, err := f.imdbOf(ctx, kind, id)
			return map[string]string{"id": imdb}, err
		})
	case "meta":
		return within(ctx, f.wait.page, func(ctx context.Context) (any, error) {
			if !imdbID.MatchString(id) {
				return nil, errNotHere
			}
			meta, err := f.meta(ctx, kind, id, language)
			return map[string]any{"meta": meta}, err
		})
	case "catalog":
		return f.catalog(ctx, kind, id, more, language)
	}
	return nil, errNotHere
}

func within(ctx context.Context, longest time.Duration, ask func(context.Context) (any, error)) (any, error) {
	ctx, cancel := context.WithTimeout(ctx, longest)
	defer cancel()
	return ask(ctx)
}

func (f *Films) takeKey(w http.ResponseWriter, r *http.Request) {
	var asked struct {
		Key string `json:"key"`
	}
	if json.NewDecoder(io.LimitReader(r.Body, maxKeyRequest)).Decode(&asked) != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	text := strings.TrimSpace(asked.Key)
	if text != "" {
		if !looksLikeKey(text) {
			http.Error(w, "this isn't a key of TMDB", http.StatusUnprocessableEntity)
			return
		}
		err := f.get(r.Context(), source{f.tmdb, text}, "/configuration", nil, &struct{}{})
		if errors.Is(err, errRefused) {
			http.Error(w, "TMDB doesn't know this key", http.StatusUnprocessableEntity)
			return
		}
		if err != nil {
			http.Error(w, "TMDB doesn't answer", http.StatusBadGateway)
			return
		}
		f.away.hears(false)
	}
	if f.key.set(text) != nil {
		http.Error(w, "the key can't be saved", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func send(w http.ResponseWriter, answer any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(answer)
}
