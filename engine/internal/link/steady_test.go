package link

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// files is how often the place of the film was asked, without the link.
func (s *far) files() int64 { return s.answers.Load() }

func TestAFilmThatPlaysIsOneRequest(t *testing.T) {
	s, h := newFar(t, 120*mega), newHere(t)
	h.watch(t, s, s.link(), 0, 100*mega).Close()
	// The film itself, and its end, where the index is.
	if asked := s.files(); asked > 2 {
		t.Errorf("the server was asked %d times for a film that just plays", asked)
	}
	if links := s.links.Load(); links != 1 {
		t.Errorf("the link was followed %d times", links)
	}
}

func TestAPlayerThatPausesLetsTheServerWait(t *testing.T) {
	s, h := newFar(t, 200*mega), newHere(t)
	film := h.watch(t, s, s.link(), 0, mega)
	defer film.Close()
	time.Sleep(time.Second)
	sent := s.sent.Load()
	time.Sleep(time.Second)
	if more := s.sent.Load() - sent; more > mega {
		t.Errorf("the server sent %d MB more while the player read nothing", more/mega)
	}
	// And it goes on with the same request.
	asked := s.files()
	got := make([]byte, 60*mega)
	if _, err := io.ReadFull(film, got); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, s.film[mega:61*mega]) {
		t.Fatal("these are not the bytes of the film")
	}
	if again := s.files() - asked; again != 0 {
		t.Errorf("the server was asked %d more times after the pause", again)
	}
}

// fastLine lets the turn of the guests come much sooner than it really does. A test with many of them would take
// minutes, and what it tests is something else.
func (h *here) fastLine() {
	guests := h.links.guests
	guests.mu.Lock()
	defer guests.mu.Unlock()
	guests.every = 10 * time.Millisecond
}

// counted is a server that refuses for a while after so many requests in a second, the way the servers of paid
// services do it. It sends so many bytes a second.
func (s *far) counted(most, speed int, refuse func(w http.ResponseWriter)) (refused *atomic.Int64) {
	var mu sync.Mutex
	var lately []time.Time
	quietUntil := time.Time{}
	refused = &atomic.Int64{}
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		mu.Lock()
		now := time.Now()
		for len(lately) > 0 && now.Sub(lately[0]) > time.Second {
			lately = lately[1:]
		}
		lately = append(lately, now)
		if len(lately) > most {
			quietUntil = now.Add(2 * time.Second)
		}
		isQuiet := now.Before(quietUntil)
		mu.Unlock()
		if isQuiet {
			refused.Add(1)
			refuse(w)
			return true
		}
		s.answers.Add(1)
		http.ServeContent(slowly{w, speed}, r, "film.mkv", time.Time{}, bytes.NewReader(s.film))
		return true
	})
	return refused
}

func TestAServerThatCountsRequests(t *testing.T) {
	if testing.Short() {
		t.Skip("takes some seconds")
	}
	t.Parallel()
	s, h := newFar(t, 120*mega), newHere(t)
	refused := s.counted(4, 25*mega, func(w http.ResponseWriter) { http.Error(w, "too many requests", http.StatusTooManyRequests) })
	// A player, and somebody who looks at many places of the film meanwhile, as fast as that goes.
	var looks sync.WaitGroup
	looks.Go(func() {
		for _, at := range []int{30, 60, 90, 45, 75, 105, 20, 50} {
			h.glance(t, s, at*mega, mega/4)
		}
	})
	h.watch(t, s, s.link(), 0, 100*mega).Close()
	looks.Wait()
	if count := refused.Load(); count > 0 {
		t.Errorf("the server refused %d requests of %d", count, s.files())
	}
	if links := s.links.Load(); links != 1 {
		t.Errorf("the link was followed %d times", links)
	}
}

func TestARefusalDoesNotLeadBackToTheLink(t *testing.T) {
	for name, status := range map[string]int{"too many requests": http.StatusTooManyRequests, "busy": http.StatusServiceUnavailable} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s, h := newFar(t, 100*mega), newHere(t)
			h.watch(t, s, s.link(), 0, mega).Close()
			var refused atomic.Int64
			s.instead(func(w http.ResponseWriter, r *http.Request) bool {
				if strings.HasPrefix(r.URL.Path, "/play/") || refused.Add(1) > 2 {
					return false
				}
				w.Header().Set("Retry-After", "1")
				http.Error(w, "not now", status)
				return true
			})
			began := time.Now()
			h.expect(t, s, s.link(), 70*mega, 72*mega)
			if links := s.links.Load(); links != 1 {
				t.Errorf("the link was followed %d times, although its place was only busy", links)
			}
			if took := time.Since(began); took < time.Second {
				t.Errorf("the server asked for a second of rest, and the film was there after %v", took)
			}
		})
	}
}

func TestAMessageInsteadOfTheFilm(t *testing.T) {
	// Some services answer "too many requests" with a short film that says so, and some with a page.
	notice := make([]byte, 2*mega)
	for name, answer := range map[string]func(w http.ResponseWriter, r *http.Request){
		"a short film": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "video/mp4")
			http.ServeContent(w, r, "wait.mp4", time.Time{}, bytes.NewReader(notice))
		},
		"a page": func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html")
			_, _ = io.WriteString(w, "<h1>Too many requests</h1>")
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s, h := newFar(t, 100*mega), newHere(t)
			// Leave the beginning uncached so the short film can answer with a 206 too.
			film := h.watch(t, s, s.link(), 20*mega, mega)
			defer film.Close()
			var messages atomic.Int64
			s.instead(func(w http.ResponseWriter, r *http.Request) bool {
				if strings.HasPrefix(r.URL.Path, "/play/") || messages.Add(1) > 2 {
					return false
				}
				answer(w, r)
				return true
			})
			// The viewer jumps, far enough for the short film to end before it, and near its start.
			for _, at := range []int{70 * mega, mega} {
				h.expect(t, s, s.link(), at, at+mega)
				if messages.Load() < 3 {
					t.Error("the jump didn't try both messages and the film")
				}
				messages.Store(0)
			}
			// The film that plays wasn't ended by that.
			got := make([]byte, mega)
			if _, err := io.ReadFull(film, got); err != nil {
				t.Fatalf("the film ended: %v", err)
			}
			if !bytes.Equal(got, s.film[21*mega:22*mega]) {
				t.Fatal("the message got into the film")
			}
		})
	}
}

func TestALinkThatTakesItsTimeIsAskedOnce(t *testing.T) {
	if testing.Short() {
		t.Skip("takes some seconds")
	}
	t.Parallel()
	s, h := newFar(t, 20*mega), newHere(t)
	s.instead(func(_ http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			// The add-on asks its service first, and that one takes a while.
			time.Sleep(8 * time.Second)
		}
		return false
	})
	h.expect(t, s, s.link(), 0, mega)
	if links := s.links.Load(); links != 1 {
		t.Errorf("the link was asked %d times while it worked on its answer", links)
	}
}

func TestAPlaceThatFallsSilentGetsOneConnectionAtATime(t *testing.T) {
	t.Parallel()
	s, h := newFar(t, 100*mega), newHere(t)
	h.watch(t, s, s.link(), 0, mega).Close()
	h.untilNobodyReads(t)
	var open, most, asked atomic.Int64
	s.instead(func(_ http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		most.Store(max(most.Load(), open.Add(1)))
		defer open.Add(-1)
		if asked.Add(1) > 2 {
			return false
		}
		<-r.Context().Done()
		return true
	})
	h.expect(t, s, s.link(), 50*mega, 51*mega)
	if most.Load() > 1 {
		t.Errorf("%d requests were open at the same time at a server that didn't answer", most.Load())
	}
}

func TestTheLinkIsNotAskedAgainAndAgain(t *testing.T) {
	if testing.Short() {
		t.Skip("takes some seconds")
	}
	t.Parallel()
	s, h := newFar(t, 100*mega), newHere(t)
	h.expect(t, s, s.link(), 0, mega)
	// Every place that the link names is gone at once.
	var place atomic.Int64
	asked := make(chan time.Time, 3)
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			select {
			case asked <- time.Now():
			default:
			}
			http.Redirect(w, r, fmt.Sprintf("/gone/%d.mkv", place.Add(1)), http.StatusFound)
		} else {
			http.Error(w, "too late", http.StatusGone)
		}
		return true
	})
	before := s.links.Load()
	// The viewer jumps. Nothing comes, so there is no answer to wait for.
	jump, err := http.NewRequestWithContext(t.Context(), http.MethodGet, h.URL+Path(s.link()), nil)
	if err != nil {
		t.Fatal(err)
	}
	jump.Header.Set("Range", fmt.Sprintf("bytes=%d-", 60*mega))
	go func() {
		if answer, err := h.Client().Do(jump); err == nil {
			_, _ = io.Copy(io.Discard, answer.Body)
			_ = answer.Body.Close()
		}
	}()
	// Twice at once, and a third time after five seconds.
	deadline := time.After(8 * time.Second)
	var second time.Time
	for i := range 3 {
		select {
		case at := <-asked:
			if i == 1 {
				second = at
			}
			if i == 2 && at.Sub(second) < 4900*time.Millisecond {
				t.Errorf("the third try came after %v", at.Sub(second))
			}
		case <-deadline:
			t.Fatalf("only %d tries in eight seconds", i)
		}
	}
	<-deadline
	if links := s.links.Load() - before; links != 3 {
		t.Errorf("the link was asked %d times in eight seconds", links)
	}
}

// held asks for a part of the film that should be here already.
func (h *here) held(t *testing.T, s *far, from, count int) *http.Response {
	t.Helper()
	r, err := http.NewRequestWithContext(t.Context(), http.MethodGet, h.URL+Path(s.link())+"?"+Held, nil)
	if err != nil {
		t.Fatal(err)
	}
	r.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", from, from+count-1))
	answer, err := h.Client().Do(r)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = answer.Body.Close() })
	return answer
}

// The sound of what the player downloads is read from what is here. The server never hears of it.
func TestWhatIsHeldCostsTheServerNothing(t *testing.T) {
	s, h := newFar(t, 60*mega), newHere(t)
	film := h.watch(t, s, s.link(), 0, 4*mega)
	defer film.Close()
	asked := s.files()
	answer := h.held(t, s, mega+123, 2*mega)
	if answer.StatusCode != http.StatusPartialContent {
		t.Fatalf("status %d", answer.StatusCode)
	}
	got, err := io.ReadAll(answer.Body)
	if err != nil || !bytes.Equal(got, s.film[mega+123:3*mega+123]) {
		t.Errorf("got %d bytes, %v", len(got), err)
	}
	if more := s.files() - asked; more != 0 {
		t.Errorf("the server was asked %d times for it", more)
	}
}

func TestWhatIsNotHeldIsRefusedAtOnce(t *testing.T) {
	s, h := newFar(t, 300*mega), newHere(t)
	if status := h.held(t, s, 0, mega).StatusCode; status != http.StatusConflict {
		t.Errorf("status %d for a film that nobody reads", status)
	}
	film := h.watch(t, s, s.link(), 0, mega)
	defer film.Close()
	asked := s.files()
	began := time.Now()
	if status := h.held(t, s, 200*mega, mega).StatusCode; status != http.StatusConflict {
		t.Errorf("status %d for a part that isn't here", status)
	}
	// What begins here and ends where nothing is: the answer breaks off, and nothing is fetched for it.
	answer := h.held(t, s, mega/2, 250*mega)
	if got, err := io.ReadAll(answer.Body); err == nil {
		t.Errorf("got %d bytes without an error", len(got))
	}
	if took := time.Since(began); took > 3*time.Second {
		t.Errorf("it took %v", took)
	}
	if more := s.files() - asked; more != 0 {
		t.Errorf("the server was asked %d times for it", more)
	}
}

func TestSomebodyWhoOnlyLooksIsNotSentToTheServerItself(t *testing.T) {
	look := func(t *testing.T, h *here, s *far) *http.Response {
		t.Helper()
		r, err := http.NewRequestWithContext(t.Context(), http.MethodGet, h.URL+Path(s.link())+"?"+Glance, nil)
		if err != nil {
			t.Fatal(err)
		}
		r.Header.Set("Range", "bytes=0-")
		answer, err := h.Client().Do(r)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = answer.Body.Close() })
		return answer
	}
	t.Run("a link that is gone", func(t *testing.T) {
		s, h := newFar(t, 0), newHere(t)
		s.instead(func(w http.ResponseWriter, _ *http.Request) bool {
			http.Error(w, "gone", http.StatusGone)
			return true
		})
		if answer := look(t, h, s); answer.StatusCode != http.StatusServiceUnavailable || answer.Header.Get("Location") != "" {
			t.Errorf("somebody who only looks got status %d and %q", answer.StatusCode, answer.Header.Get("Location"))
		}
		// The player may still try it itself.
		if answer := h.ask(t, s.link(), "0-"); answer.StatusCode != http.StatusTemporaryRedirect {
			t.Errorf("the player got status %d", answer.StatusCode)
		}
	})
	t.Run("a server that only sends whole files", func(t *testing.T) {
		s, h := newFar(t, 0), newHere(t)
		s.instead(func(w http.ResponseWriter, _ *http.Request) bool {
			_, _ = w.Write(make([]byte, 2*mega))
			return true
		})
		// Nothing is read here, so there is no line to keep.
		if answer := look(t, h, s); answer.StatusCode != http.StatusTemporaryRedirect || answer.Header.Get("Location") != s.link() {
			t.Errorf("got status %d and %q", answer.StatusCode, answer.Header.Get("Location"))
		}
	})
}

// A player jumps by opening the new place before it closes the old one. What still came ahead of the old place would
// take the line from the new one just when the viewer waits for it.
func TestAJumpDoesNotKeepTheOldPlaceComing(t *testing.T) {
	s, h := newFar(t, 200*mega), newHere(t)
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		http.ServeContent(slowly{counting{w, s}, 2 * mega}, r, "film.mkv", time.Time{}, bytes.NewReader(s.film))
		return true
	})
	old := h.watch(t, s, s.link(), 0, mega/2)
	jumped := h.watch(t, s, s.link(), 100*mega, mega/2)
	f, err := h.links.film(s.link(), true)
	if err != nil {
		t.Fatal(err)
	}
	defer h.links.giveBack(f)
	ahead := func(before int64) (most int64) {
		f.mu.Lock()
		defer f.mu.Unlock()
		for _, one := range f.runs {
			if one.next < before {
				most = max(most, one.end-one.next)
			}
		}
		return most
	}
	if coming := ahead(100 * mega); coming > 2*blockSize {
		t.Errorf("%d KB still come ahead of the place that the player left", coming>>10)
	}
	// The new place didn't work out, and the player goes on with the reader that it kept.
	jumped.Close()
	got := make([]byte, 2*mega)
	if _, err := io.ReadFull(old, got); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, s.film[mega/2:mega/2+2*mega]) {
		t.Fatal("these are not the bytes of the film")
	}
	if coming := ahead(100 * mega); coming < mega {
		t.Errorf("only %d KB come ahead of the player again", coming>>10)
	}
}

// The player still reads from the place that it left while the place it jumped to is opening, and the server gives
// one connection.
func TestThePlaceThatWasLeftDoesNotTakeTheLine(t *testing.T) {
	s, h := newFar(t, 200*mega), newHere(t)
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		http.ServeContent(slowly{counting{w, s}, 2 * mega}, r, "film.mkv", time.Time{}, bytes.NewReader(s.film))
		return true
	})
	old := h.watch(t, s, s.link(), 0, mega/2)
	f, err := h.links.film(s.link(), true)
	if err != nil {
		t.Fatal(err)
	}
	defer h.links.giveBack(f)
	f.mu.Lock()
	f.most = 1
	f.mu.Unlock()
	jumped := h.watch(t, s, s.link(), 100*mega, mega/2)
	go io.Copy(io.Discard, old) // It ends when the test closes it.
	var most atomic.Int64
	stop := make(chan struct{})
	go func() {
		for {
			select {
			case <-stop:
				return
			case <-time.After(10 * time.Millisecond):
			}
			f.mu.Lock()
			for _, one := range f.runs {
				if one.next < 100*mega {
					most.Store(max(most.Load(), one.end-one.next))
				}
			}
			f.mu.Unlock()
		}
	}()
	// More than one request brings, so that the line is given again while the old place still waits for it.
	got := make([]byte, 12*mega)
	if _, err := io.ReadFull(jumped, got); err != nil {
		t.Fatal(err)
	}
	close(stop)
	if !bytes.Equal(got, s.film[100*mega+mega/2:100*mega+mega/2+12*mega]) {
		t.Fatal("these are not the bytes of the film")
	}
	if most.Load() > 2*blockSize {
		t.Errorf("a request of %d KB went out for the place that the player left", most.Load()>>10)
	}
}

func TestTheFirstAnswerIsNotTheFilmYet(t *testing.T) {
	// A service that is busy sends a few words with a 200 before it sends the film.
	for name, words := range map[string]string{
		"nothing": "", "a few words": "please wait", "words without a length": "please wait",
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s, h := newFar(t, 40*mega), newHere(t)
			var early atomic.Int64
			s.instead(func(w http.ResponseWriter, _ *http.Request) bool {
				if early.Add(1) > 4 {
					return false
				}
				w.Header().Set("Content-Type", "application/octet-stream")
				if name == "words without a length" {
					_ = http.NewResponseController(w).Flush()
				}
				_, _ = io.WriteString(w, words)
				return true
			})
			began := time.Now()
			h.expect(t, s, s.link(), 0, mega)
			if took := time.Since(began); took > 5*time.Second {
				t.Errorf("the film took %v", took)
			}
		})
	}
}

func TestALinkThatIsNoFilmGoesToThePlayerSoon(t *testing.T) {
	for name, kind := range map[string]string{
		"a list of parts": "application/vnd.apple.mpegurl", "a page": "text/html", "something": "application/octet-stream",
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s, h := newFar(t, 40*mega), newHere(t)
			s.instead(func(w http.ResponseWriter, _ *http.Request) bool {
				w.Header().Set("Content-Type", kind)
				_, _ = io.WriteString(w, "#EXTM3U\n")
				return true
			})
			began := time.Now()
			if answer := h.ask(t, s.link(), "0-"); answer.StatusCode != http.StatusTemporaryRedirect {
				t.Fatalf("got status %d", answer.StatusCode)
			}
			most := 2 * time.Second
			if name == "something" {
				most = 5 * time.Second
			}
			if took := time.Since(began); took > most {
				t.Errorf("the player waited %v", took)
			}
			if name == "a list of parts" && s.links.Load() != 1 {
				t.Errorf("the link was asked %d times for a list", s.links.Load())
			}
		})
	}
}

func TestAStreamWithoutALengthGoesToThePlayerSoon(t *testing.T) {
	// A film that is made while it is sent has no length, and it can start slowly.
	for name, first := range map[string]int{"fast": 256 << 10, "slow": 100} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s, h := newFar(t, 40*mega), newHere(t)
			s.instead(func(w http.ResponseWriter, r *http.Request) bool {
				w.Header().Set("Content-Type", "video/mp2t")
				_, _ = w.Write(make([]byte, first))
				_ = http.NewResponseController(w).Flush()
				select {
				case <-r.Context().Done():
				case <-time.After(5 * time.Second):
				}
				return true
			})
			began := time.Now()
			if answer := h.ask(t, s.link(), "0-"); answer.StatusCode != http.StatusTemporaryRedirect {
				t.Fatalf("got status %d", answer.StatusCode)
			}
			if took := time.Since(began); took > 2*time.Second {
				t.Errorf("the player waited %v", took)
			}
			if s.links.Load() != 1 {
				t.Errorf("the link was asked %d times", s.links.Load())
			}
		})
	}
}

func TestALinkThatWasNoFilmIsAskedAgainLater(t *testing.T) {
	s, h := newFar(t, 40*mega), newHere(t)
	s.instead(func(w http.ResponseWriter, _ *http.Request) bool {
		w.Header().Set("Content-Type", "text/html")
		_, _ = io.WriteString(w, "<h1>Come back later</h1>")
		return true
	})
	if answer := h.ask(t, s.link(), "0-"); answer.StatusCode != http.StatusTemporaryRedirect {
		t.Fatalf("got status %d", answer.StatusCode)
	}
	s.instead(nil)
	h.links.mu.Lock()
	for _, f := range h.links.films {
		f.mu.Lock()
		f.began = f.began.Add(-noFilmTime)
		f.mu.Unlock()
	}
	h.links.mu.Unlock()
	h.expect(t, s, s.link(), 0, mega)
}

func TestTheLogGetsOnlyTheEndOfAServersName(t *testing.T) {
	for address, want := range map[string]string{
		"https://media.example?token=SECRET.KEY":        "media.example",
		"https://media.example#SECRET.KEY":              "media.example",
		"https://name:SECRET@a.media.example:8443/film": "media.example",
		"https://SECRET.media.example/film":             "media.example",
		"https://media.example\\SECRET.KEY":             "",
		"%zz://SECRET.KEY":                              "",
		"http://127.0.0.1:7000/SECRET":                  "a number",
	} {
		if got := domain(hostOf(address)); got != want {
			t.Errorf("the log gets %q instead of %q", got, want)
		}
	}
}
