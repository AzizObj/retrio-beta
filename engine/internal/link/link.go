// Package link gives films behind a link on the internet to the player and to everybody else in the app who reads
// them. The way to the file is followed once, a part that two of them read comes once, and a connection that breaks
// is mended before the player notices.
//
// The player tries a link itself when it can't be read like that: a playlist, a server at home, a server that only
// sends whole files.
package link

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/gateway"
	"github.com/rivulet-kodi/rivulet-engine/internal/netguard"
)

const (
	// A film that nobody reads stays so long. The player closes a film and opens it again when something fails.
	keepTime = time.Minute
	// More at the same time than anybody watches.
	mostFilms   = 8
	mostReaders = 24
	// The link of an add-on can take long to lead to its file. The app tells the viewer much earlier that something is
	// wrong, and the player gives up a little later.
	openTime = 50 * time.Second
	// Servers know the player by this name.
	userAgent = "libmpv"
	// Glance is what stands behind the ? for somebody who only looks at something here and there, like the pictures of
	// the seek bar.
	Glance = "glance"
	// Hungry is what stands behind the ? when the app tells that the picture stands still and waits for this film.
	Hungry = "hungry"
	// Held is what stands behind the ? for somebody who wants a part of the film only when it is here already, or comes
	// for the player just now: the sound of what the player downloads. The servers are asked nothing for it.
	Held = "held"
)

// Links holds the films that are read now, and those that were a moment ago.
type Links struct {
	// Room is how many bytes a film may hold in memory. Zero is what the player on a computer needs.
	Room int64

	client *http.Client
	work   sync.WaitGroup

	mu     sync.Mutex
	films  map[string]*film
	newest *film // The one that was opened last. The line is for it.
	closed bool
	// Everybody but the player waits here for a turn.
	guests *gate
}

// NewClient makes a client for links. With onlyPublic a link never leads to this computer or its network.
func NewClient(onlyPublic bool) *http.Client {
	guard := netguard.DialControl(onlyPublic)
	dialer := &net.Dialer{Timeout: 10 * time.Second, Control: func(network, address string, c syscall.RawConn) error {
		if err := guard(network, address, c); err != nil {
			return fmt.Errorf("%w: %w", errNoFilm, err)
		}
		return nil
	}}
	return &http.Client{
		CheckRedirect: netguard.CheckRedirect,
		Transport: gateway.Wrap(&http.Transport{
			DialContext:            dialer.DialContext,
			TLSHandshakeTimeout:    10 * time.Second,
			IdleConnTimeout:        keepTime,
			MaxIdleConnsPerHost:    mostRuns,
			MaxResponseHeaderBytes: 256 << 10,
			ReadBufferSize:         64 << 10,
			DisableCompression:     true,
			// Many requests on one connection share its speed, and one lost packet stops them all.
			TLSNextProto: map[string]func(string, *tls.Conn) http.RoundTripper{},
		}, onlyPublic),
	}
}

// New makes Links.
func New(onlyPublic bool) *Links {
	return &Links{films: map[string]*film{}, guests: newGate(), client: NewClient(onlyPublic)}
}

// PlayerWaits tells whether somebody watches a film and has nothing to show, or is about to have nothing.
func (l *Links) PlayerWaits() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	for _, f := range l.films {
		f.mu.Lock()
		waits := f.playerWaits()
		f.mu.Unlock()
		if waits {
			return true
		}
	}
	return false
}

// Close ends all requests.
func (l *Links) Close() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.closed = true
	l.newest = nil
	for address, f := range l.films {
		f.close()
		delete(l.films, address)
	}
	l.work.Wait()
	l.client.CloseIdleConnections()
}

// film finds the film of a link or begins one. Whoever gets it has to give it back.
func (l *Links) film(address string, isGlance bool) (*film, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	f := l.films[address]
	if f != nil && (f.isLost() || f.users == 0 && f.isSilent()) {
		l.drop(f)
		f = nil
	}
	if f == nil {
		l.makeRoom()
		if l.closed || len(l.films) >= mostFilms {
			return nil, errors.New("too many films")
		}
		f = newFilm(*l.client, address, l.guests)
		f.allowed = l.Room
		f.work = &l.work
		l.films[address] = f
	}
	if f != l.newest && !isGlance {
		l.newest = f
		for _, other := range l.films {
			if other != f {
				other.giveWay()
			}
		}
	}
	if f.users == 0 && !isGlance {
		f.hurry()
	}
	f.users++
	if f.leaving != nil {
		f.leaving.Stop()
	}
	return f, nil
}

// giveHeld answers with a part of a film that is read here, as far as it is in memory or on its way.
func (l *Links) giveHeld(w http.ResponseWriter, r *http.Request, address string) {
	notHeld := func() { http.Error(w, "not here now", http.StatusConflict) }
	l.mu.Lock()
	f := l.films[address]
	if f != nil {
		f.users++
		if f.leaving != nil {
			f.leaving.Stop()
		}
	}
	l.mu.Unlock()
	if f == nil {
		notHeld()
		return
	}
	defer l.giveBack(f)
	header := r.Header.Get("Range")
	from, to, partial := part(header, f.known())
	if !partial || from >= to {
		notHeld()
		return
	}
	reader, err := f.joinHeld(from, to)
	if err != nil {
		notHeld()
		return
	}
	defer f.leave(reader)
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.FormatInt(to-from, 10))
	w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", from, to-1, f.known()))
	w.WriteHeader(http.StatusPartialContent)
	if err := f.send(r.Context(), w, reader, from, to); err != nil {
		// The rest isn't here any more. An answer that just ended would look complete.
		panic(http.ErrAbortHandler)
	}
}

// starve notes that the picture stands still for a film that is read here.
func (l *Links) starve(address string) {
	l.mu.Lock()
	f := l.films[address]
	l.mu.Unlock()
	if f == nil {
		return
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.starved = time.Now()
	f.sendGuestsAway()
	f.news.Broadcast()
}

// makeRoom forgets the films that nobody reads, but not the last one of them. The viewer can still go back in an
// episode while the next one gets ready.
func (l *Links) makeRoom() {
	var last *film
	for _, f := range l.films {
		if f.users > 0 {
			continue
		}
		if last != nil && last.left.After(f.left) {
			l.drop(f)
			continue
		}
		if last != nil {
			l.drop(last)
		}
		last = f
	}
}

func (l *Links) giveBack(f *film) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if f != l.newest {
		f.giveWay()
	}
	if f.users--; f.users > 0 || l.films[f.address] != f {
		return
	}
	f.tell()
	f.left = time.Now()
	f.leaving = time.AfterFunc(keepTime, func() {
		l.mu.Lock()
		defer l.mu.Unlock()
		if f.users == 0 {
			l.drop(f)
		}
	})
}

func (l *Links) drop(f *film) {
	f.close()
	if l.films[f.address] == f {
		delete(l.films, f.address)
	}
	if l.newest == f {
		l.newest = nil
	}
}

// tell writes to the log what a film took from its servers since the last time, if that is anything.
func (f *film) tell() {
	f.mu.Lock()
	defer f.mu.Unlock()
	now := counts0{f.count.link, f.count.place, f.count.refused, f.count.again}
	if now == f.count.told {
		return
	}
	f.count.told = now
	slog.Warn("link: a film was read", "megabyte", f.count.bytes>>20, "asked", now.place, "links", now.link,
		"refused", now.refused, "again", now.again, "most open", f.count.mostOpen, "failed", f.failed != nil)
}

// Path is where Links gives the film behind a link.
func Path(address string) string {
	return "/link/" + url.PathEscape(address) + "/film"
}

// Before returns a handler that takes what is for it, and leaves the rest to next.
func (l *Links) Before(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/link/") {
			l.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ServeHTTP answers /link/{the link, escaped}/{the name of the file}.
func (l *Links) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	address, err := target(r.URL)
	if err != nil {
		http.Error(w, "bad link", http.StatusBadRequest)
		return
	}
	sendBack := func() {
		w.Header().Set("Location", address)
		w.WriteHeader(http.StatusTemporaryRedirect)
	}
	if r.URL.RawQuery == Hungry {
		l.starve(address)
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.URL.RawQuery == Held {
		l.giveHeld(w, r, address)
		return
	}
	isGlance := r.URL.RawQuery == Glance
	notNow := func(quiet time.Duration) {
		w.Header().Set("Retry-After", strconv.Itoa(int(quiet.Seconds())+1))
		http.Error(w, "not now", http.StatusServiceUnavailable)
	}
	if quiet := l.guests.quietFor(time.Now()); isGlance && quiet > 0 {
		notNow(quiet)
		return
	}
	// The player gets on by itself with a link that can't be read here. Somebody who only looks would go past the line
	// and ask a server that just said no, so it comes back later.
	leave := sendBack
	if isGlance {
		leave = func() { notNow(l.guests.quietFor(time.Now())) }
	}
	f, err := l.film(address, isGlance)
	if err != nil {
		leave()
		return
	}
	defer l.giveBack(f)

	header := r.Header.Get("Range")
	from, to := wish(header)
	reader, err := f.join(from, to, isGlance)
	if err != nil {
		leave()
		return
	}
	defer f.leave(reader)
	ctx, cancel := context.WithTimeout(r.Context(), openTime)
	size, kind, err := f.open(ctx, reader)
	cancel()
	if errors.Is(err, errQuiet) {
		notNow(l.guests.quietFor(time.Now()))
		return
	}
	if isDead(err) {
		// The player would go on trying for a minute. With this answer it doesn't, and the viewer can take another link.
		http.Error(w, "the server doesn't answer", http.StatusFailedDependency)
		return
	}
	if errors.Is(err, errNoFilm) {
		// Nothing here stands between such a link and whoever reads it.
		sendBack()
		return
	}
	if err != nil {
		leave()
		return
	}

	from, to, partial := part(header, size)
	w.Header().Set("Accept-Ranges", "bytes")
	if from >= to {
		w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", size))
		w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
		return
	}
	w.Header().Set("Content-Type", kind)
	w.Header().Set("Content-Length", strconv.FormatInt(to-from, 10))
	status := http.StatusOK
	if partial {
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", from, to-1, size))
		status = http.StatusPartialContent
	}
	w.WriteHeader(status)
	if r.Method == http.MethodHead {
		return
	}
	if err := f.send(r.Context(), w, reader, from, to); err != nil {
		// An answer that just ended would look like the end of the film.
		panic(http.ErrAbortHandler)
	}
}

// target reads the link out of an address.
func target(address *url.URL) (string, error) {
	parts := strings.SplitN(strings.TrimPrefix(address.EscapedPath(), "/"), "/", 3)
	if len(parts) < 2 {
		return "", errors.New("no link")
	}
	link, err := url.PathUnescape(parts[1])
	if err != nil {
		return "", err
	}
	if !strings.HasPrefix(link, "https://") && !strings.HasPrefix(link, "http://") {
		return "", errors.New("no link")
	}
	return link, nil
}

// wish is the part that a Range header asks for, as far as it is known without the size of the film.
func wish(header string) (from, to int64) {
	first, last, found := bounds(header)
	if !found || first < 0 {
		return 0, everything
	}
	if last < 0 {
		return first, everything
	}
	return first, last + 1
}

// part is what a Range header asks for in a film of this size. There is no such part when from isn't before to.
func part(header string, size int64) (from, to int64, partial bool) {
	first, last, found := bounds(header)
	switch {
	case !found:
		return 0, size, false
	case first < 0: // The last bytes.
		return max(size-last, 0), size, true
	case last < 0:
		return first, size, true
	}
	return first, min(last+1, size), true
}

// bounds reads "bytes=1-2". A number that isn't there is negative. Several parts at once are as good as the whole film.
func bounds(header string) (first, last int64, found bool) {
	from, to, dash := strings.Cut(strings.TrimPrefix(header, "bytes="), "-")
	if !dash || !strings.HasPrefix(header, "bytes=") || from == "" && to == "" {
		return 0, 0, false
	}
	number := func(text string) (int64, bool) {
		if text == "" {
			return -1, true
		}
		n, err := strconv.ParseInt(text, 10, 62)
		return n, err == nil && n >= 0
	}
	first, begins := number(from)
	last, ends := number(to)
	if !begins || !ends || first >= 0 && last >= 0 && last < first {
		return 0, 0, false
	}
	return first, last, true
}

// send writes a part of the film as it comes.
func (f *film) send(ctx context.Context, w io.Writer, r *reader, from, to int64) error {
	stop := context.AfterFunc(ctx, f.wake)
	defer stop()
	f.move(r, from, to)
	for from < to {
		data, err := f.next(ctx, r)
		if err != nil {
			return err
		}
		if _, err := w.Write(data); err != nil {
			return err
		}
		from += int64(len(data))
		f.advance(r, len(data))
	}
	return nil
}
