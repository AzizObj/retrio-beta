package link

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// far is a server on the internet: a link that leads to a film, and the film.
type far struct {
	*httptest.Server
	film []byte

	links, answers, connections atomic.Int64
	sent                        atomic.Int64

	mu   sync.Mutex
	play func(w http.ResponseWriter, r *http.Request) bool // Answers instead of the server, if it wants to.
	asks []string
}

func newFar(t *testing.T, size int) *far {
	t.Helper()
	s := &far{film: make([]byte, size)}
	_, _ = rand.NewChaCha8([32]byte{3}).Read(s.film)
	s.Server = httptest.NewUnstartedServer(http.HandlerFunc(s.serve))
	s.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			s.connections.Add(1)
		}
	}
	s.Start()
	t.Cleanup(s.CloseClientConnections)
	t.Cleanup(s.Close)
	return s
}

func (s *far) link() string { return s.URL + "/play/a key?user=1&file=a b.mkv" }

func (s *far) instead(play func(w http.ResponseWriter, r *http.Request) bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.play = play
}

func (s *far) serve(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	play := s.play
	s.asks = append(s.asks, r.URL.Path+" "+r.Header.Get("Range"))
	s.mu.Unlock()
	if strings.HasPrefix(r.URL.Path, "/play/") {
		s.links.Add(1)
	} else {
		s.answers.Add(1)
	}
	if play != nil && play(w, r) {
		return
	}
	if strings.HasPrefix(r.URL.Path, "/play/") {
		http.Redirect(w, r, "/files/film.mkv", http.StatusFound)
		return
	}
	w.Header().Set("Content-Type", "video/x-matroska")
	http.ServeContent(counting{w, s}, r, "film.mkv", time.Time{}, bytes.NewReader(s.film))
}

type counting struct {
	http.ResponseWriter
	server *far
}

func (c counting) Write(data []byte) (int, error) {
	n, err := c.ResponseWriter.Write(data)
	c.server.sent.Add(int64(n))
	return n, err
}

// here is the engine, as the player sees it.
type here struct {
	*httptest.Server
	links *Links
}

func newHere(t *testing.T) *here {
	t.Helper()
	h := &here{links: New(false)}
	h.Server = httptest.NewServer(h.links)
	h.Client().CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	t.Cleanup(h.Close)
	t.Cleanup(h.links.Close)
	t.Cleanup(h.CloseClientConnections)
	return h
}

func (h *here) ask(t *testing.T, link, part string) *http.Response {
	t.Helper()
	r, err := http.NewRequestWithContext(t.Context(), http.MethodGet, h.URL+"/link/"+url.PathEscape(link)+"/film.mkv", nil)
	if err != nil {
		t.Fatal(err)
	}
	if part != "" {
		r.Header.Set("Range", "bytes="+part)
	}
	answer, err := h.Client().Do(r)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = answer.Body.Close() })
	return answer
}

// expect reads a part and compares it with the film.
func (h *here) expect(t *testing.T, s *far, link string, from, to int) {
	t.Helper()
	answer := h.ask(t, link, fmt.Sprintf("%d-%d", from, to-1))
	if answer.StatusCode != http.StatusPartialContent {
		t.Fatalf("got status %d", answer.StatusCode)
	}
	got, err := io.ReadAll(answer.Body)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, s.film[from:to]) {
		t.Fatalf("the bytes from %d to %d are not those of the film", from, to)
	}
}

// watch opens the film like a player and reads so much of it.
func (h *here) watch(t *testing.T, s *far, link string, from, count int) io.ReadCloser {
	t.Helper()
	answer := h.ask(t, link, fmt.Sprintf("%d-", from))
	if answer.StatusCode != http.StatusPartialContent {
		t.Fatalf("got status %d", answer.StatusCode)
	}
	got := make([]byte, count)
	if _, err := io.ReadFull(answer.Body, got); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, s.film[from:from+count]) {
		t.Fatal("these are not the bytes of the film")
	}
	return answer.Body
}

const mega = 1 << 20

// look opens the film like the pictures of the seek bar and reads so much of it.
func (h *here) look(t *testing.T, s *far, from, count int) io.ReadCloser {
	t.Helper()
	r, err := http.NewRequestWithContext(t.Context(), http.MethodGet, h.URL+Path(s.link())+"?"+Glance, nil)
	if err != nil {
		t.Fatal(err)
	}
	r.Header.Set("Range", fmt.Sprintf("bytes=%d-", from))
	answer, err := h.Client().Do(r)
	if err != nil {
		t.Fatal(err)
	}
	got := make([]byte, count)
	if _, err := io.ReadFull(answer.Body, got); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, s.film[from:from+count]) {
		t.Fatal("these are not the bytes of the film")
	}
	return answer.Body
}

// starve tells the engine what the app tells it when the picture stands still.
func (h *here) starve(t *testing.T, s *far) {
	t.Helper()
	r, err := http.NewRequestWithContext(t.Context(), http.MethodGet, h.URL+Path(s.link())+"?"+Hungry, nil)
	if err != nil {
		t.Fatal(err)
	}
	answer, err := h.Client().Do(r)
	if err != nil {
		t.Fatal(err)
	}
	_ = answer.Body.Close()
}

// watchHungry reads like a player whose picture stands still all the time.
func (h *here) watchHungry(t *testing.T, s *far, from, count int) {
	t.Helper()
	film := h.ask(t, s.link(), fmt.Sprintf("%d-", from))
	defer film.Body.Close()
	h.starve(t, s)
	said := time.Now()
	got := make([]byte, 0, count)
	part := make([]byte, 256<<10)
	for len(got) < count {
		if time.Since(said) > time.Second {
			h.starve(t, s)
			said = time.Now()
		}
		n, err := film.Body.Read(part[:min(len(part), count-len(got))])
		got = append(got, part[:n]...)
		if errors.Is(err, io.EOF) && len(got) == count {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	if !bytes.Equal(got, s.film[from:from+count]) {
		t.Fatal("these are not the bytes of the film")
	}
}

func (h *here) glance(t *testing.T, s *far, from, count int) {
	t.Helper()
	_ = h.look(t, s, from, count).Close()
}

// untilNobodyReads waits for the engine to notice that everybody is gone.
func (h *here) untilNobodyReads(t *testing.T) {
	t.Helper()
	for range 200 {
		h.links.mu.Lock()
		users := 0
		for _, f := range h.links.films {
			users += f.users
		}
		h.links.mu.Unlock()
		if users == 0 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("somebody still reads")
}

func TestThePlayerAndTheSubtitlesReadTheSameStart(t *testing.T) {
	s, h := newFar(t, 40*mega), newHere(t)
	var both sync.WaitGroup
	for range 3 {
		both.Go(func() { h.expect(t, s, s.link(), 0, 6*mega) })
	}
	both.Wait()
	if links := s.links.Load(); links != 1 {
		t.Errorf("the link was followed %d times", links)
	}
	if sent := s.sent.Load(); sent > 26*mega {
		t.Errorf("the server had to send %d MB", sent/mega)
	}
}

func TestSomebodyWhoJumpsDoesNotFollowTheLinkAgain(t *testing.T) {
	s, h := newFar(t, 200*mega), newHere(t)
	for _, at := range []int{0, 150, 20, 199, 90} {
		h.watch(t, s, s.link(), at*mega, mega/2).Close()
	}
	if links := s.links.Load(); links != 1 {
		t.Errorf("the link was followed %d times", links)
	}
}

func TestAPlayerThatRestsHoldsNoLine(t *testing.T) {
	s, h := newFar(t, 200*mega), newHere(t)
	h.watch(t, s, s.link(), 0, mega)
	time.Sleep(500 * time.Millisecond)
	// What the player and the system hold themselves comes on top of what lies ready.
	if sent := s.sent.Load(); sent > aheadMost+runSize+8*mega {
		t.Errorf("the server had to send %d MB", sent/mega)
	}
}

func TestTheConnectionBreaksInTheMiddle(t *testing.T) {
	s, h := newFar(t, 30*mega), newHere(t)
	var broken atomic.Int64
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		// The player's request has no end.
		from, to := 0, len(s.film)-1
		if found, _ := fmt.Sscanf(r.Header.Get("Range"), "bytes=%d-%d", &from, &to); found == 0 || strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		if to-from < mega || broken.Add(1) > 5 {
			return false
		}
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", from, to, len(s.film)))
		w.Header().Set("Content-Length", fmt.Sprint(to+1-from))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(s.film[from : from+mega/2])
		panic(http.ErrAbortHandler)
	})
	h.watch(t, s, s.link(), 0, 30*mega)
	if broken.Load() < 5 {
		t.Error("nothing broke")
	}
}

func TestThePlaceIsGoneAfterALongPause(t *testing.T) {
	s, h := newFar(t, 100*mega), newHere(t)
	film := h.watch(t, s, s.link(), 0, mega)
	defer film.Close()
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		switch {
		case strings.HasPrefix(r.URL.Path, "/play/"):
			http.Redirect(w, r, "/new/film.mkv", http.StatusFound)
			return true
		case strings.HasPrefix(r.URL.Path, "/files/"):
			http.Error(w, "too late", http.StatusForbidden)
			return true
		}
		return false
	})
	h.expect(t, s, s.link(), 70*mega, 72*mega)
	if links := s.links.Load(); links != 2 {
		t.Errorf("the link was followed %d times", links)
	}
}

func TestAConnectionThatDiedQuietly(t *testing.T) {
	s, h := newFar(t, 100*mega), newHere(t)
	h.expect(t, s, s.link(), 0, mega)
	// The server is behind something that forgot the connections it had.
	old := map[string]bool{}
	var mu sync.Mutex
	first := true
	s.instead(func(_ http.ResponseWriter, r *http.Request) bool {
		mu.Lock()
		silent := first || old[r.RemoteAddr]
		first = false
		old[r.RemoteAddr] = silent
		mu.Unlock()
		if silent {
			<-r.Context().Done()
		}
		return silent
	})
	began := time.Now()
	h.expect(t, s, s.link(), 60*mega, 61*mega)
	if took := time.Since(began); took > placePatience+time.Second {
		t.Errorf("it took %v", took)
	}
	if links := s.links.Load(); links != 1 {
		t.Errorf("the link was followed %d times", links)
	}
}

func TestTheServerForgetsTwoRequests(t *testing.T) {
	t.Parallel()
	s, h := newFar(t, 40*mega), newHere(t)
	h.expect(t, s, s.link(), 0, mega)
	var asked atomic.Int64
	s.instead(func(_ http.ResponseWriter, r *http.Request) bool {
		if !strings.HasPrefix(r.Header.Get("Range"), fmt.Sprintf("bytes=%d-", 20*mega)) || asked.Add(1) > 2 {
			return false
		}
		<-r.Context().Done()
		return true
	})
	began := time.Now()
	h.expect(t, s, s.link(), 20*mega, 21*mega)
	if took := time.Since(began); took > 3*placePatience+time.Second {
		t.Fatalf("the third request came after %v", took)
	}
}

func TestTheLinkIsForgottenOnce(t *testing.T) {
	if testing.Short() {
		t.Skip("takes some seconds")
	}
	s, h := newFar(t, 20*mega), newHere(t)
	var asked atomic.Int64
	s.instead(func(_ http.ResponseWriter, r *http.Request) bool {
		if asked.Add(1) == 1 {
			<-r.Context().Done()
			return true
		}
		return false
	})
	began := time.Now()
	h.expect(t, s, s.link(), 0, mega)
	if took := time.Since(began); took > linkPatience+time.Second {
		t.Errorf("it took %v", took)
	}
}

func TestThePlayerTriesOtherLinksItself(t *testing.T) {
	for name, play := range map[string]func(w http.ResponseWriter, r *http.Request){
		"a playlist": func(w http.ResponseWriter, r *http.Request) {
			http.ServeContent(w, r, "live.m3u8", time.Time{}, strings.NewReader("#EXTM3U\n"))
		},
		"a server that only sends whole files": func(w http.ResponseWriter, _ *http.Request) {
			_, _ = w.Write(make([]byte, 2*mega))
		},
		"a link that is gone": func(w http.ResponseWriter, _ *http.Request) {
			http.Error(w, "gone", http.StatusGone)
		},
		"a film without an end": func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Range", "bytes 0-9/9223372036854775807")
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write(make([]byte, 10))
		},
		"a part from somewhere else": func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Range", "bytes 5-9/50000000")
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write(make([]byte, 5))
		},
	} {
		t.Run(name, func(t *testing.T) {
			s, h := newFar(t, 0), newHere(t)
			s.instead(func(w http.ResponseWriter, r *http.Request) bool { play(w, r); return true })
			answer := h.ask(t, s.link(), "0-")
			if answer.StatusCode != http.StatusTemporaryRedirect || answer.Header.Get("Location") != s.link() {
				t.Errorf("got status %d and %q", answer.StatusCode, answer.Header.Get("Location"))
			}
		})
	}
}

func TestTheServerIsGone(t *testing.T) {
	t.Parallel()
	gone, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	link := "http://" + gone.Addr().String() + "/film.mkv"
	_ = gone.Close()

	began := time.Now()
	answer := newHere(t).ask(t, link, "0-")
	if took := time.Since(began); answer.StatusCode != http.StatusFailedDependency || took > refusedTime+5*time.Second {
		t.Fatalf("got status %d after %v", answer.StatusCode, took)
	}
}

func TestTheServerIsBusy(t *testing.T) {
	for name, times := range map[string]int64{"for a moment": 3, "for long": 1000} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s, h := newFar(t, 3<<20), newHere(t)
			s.instead(func(w http.ResponseWriter, _ *http.Request) bool {
				if s.links.Load() > times {
					return false
				}
				w.WriteHeader(http.StatusServiceUnavailable)
				return true
			})
			if times < 10 {
				h.expect(t, s, s.link(), 0, 1<<20)
				return
			}
			began := time.Now()
			answer := h.ask(t, s.link(), "0-")
			if took := time.Since(began); answer.StatusCode != http.StatusFailedDependency || took > refusedTime+5*time.Second {
				t.Fatalf("got status %d after %v", answer.StatusCode, took)
			}
			if asked := s.links.Load(); asked > 12 {
				t.Errorf("a busy server was asked %d times", asked)
			}
		})
	}
}

func TestTheViewerTriesAgain(t *testing.T) {
	t.Parallel()
	s, h := newFar(t, 3<<20), newHere(t)
	isForgotten := make(chan struct{})
	s.instead(func(_ http.ResponseWriter, r *http.Request) bool {
		if s.links.Load() > 1 {
			return false
		}
		close(isForgotten)
		<-r.Context().Done()
		return true
	})
	ctx, leave := context.WithCancel(t.Context())
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, h.URL+Path(s.link()), nil)
	if err != nil {
		t.Fatal(err)
	}
	over := make(chan struct{})
	go func() {
		defer close(over)
		if answer, err := h.Client().Do(r); err == nil {
			_ = answer.Body.Close()
		}
	}()
	<-isForgotten
	h.links.mu.Lock()
	f := h.links.films[s.link()]
	h.links.mu.Unlock()
	f.mu.Lock()
	f.began = f.began.Add(-openingTime)
	f.mu.Unlock()
	leave()
	<-over
	h.untilNobodyReads(t)

	began := time.Now()
	h.expect(t, s, s.link(), 0, 1<<20)
	if took := time.Since(began); took > 2*time.Second {
		t.Fatalf("the second try waited %v for the first one", took)
	}
}

func TestAnOldCertificateIsLeftToThePlayer(t *testing.T) {
	s := httptest.NewTLSServer(http.NotFoundHandler())
	t.Cleanup(s.Close)
	began := time.Now()
	answer := newHere(t).ask(t, s.URL+"/film.mkv", "0-")
	if took := time.Since(began); answer.StatusCode != http.StatusTemporaryRedirect || took > 2*time.Second {
		t.Fatalf("got status %d after %v", answer.StatusCode, took)
	}
}

func TestTheWayNeedsACookie(t *testing.T) {
	s, h := newFar(t, 20*mega), newHere(t)
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			http.SetCookie(w, &http.Cookie{Name: "visitor", Value: "1", Path: "/"})
			return false
		}
		if _, err := r.Cookie("visitor"); err != nil {
			http.Error(w, "who are you", http.StatusForbidden)
			return true
		}
		return false
	})
	h.expect(t, s, s.link(), 12*mega, 13*mega)
}

func TestWhatThePlayerLeftBehindStops(t *testing.T) {
	s, h := newFar(t, 200*mega), newHere(t)
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		http.ServeContent(slowly{counting{w, s}, 10 * mega}, r, "film.mkv", time.Time{}, bytes.NewReader(s.film))
		return true
	})
	first := h.watch(t, s, s.link(), 0, mega/2)
	second := h.watch(t, s, s.link(), 100*mega, mega/2)
	first.Close()
	time.Sleep(100 * time.Millisecond)
	f, err := h.links.film(s.link(), true)
	if err != nil {
		t.Fatal(err)
	}
	defer h.links.giveBack(f)
	defer second.Close()
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, one := range f.runs {
		if one.next < 100*mega {
			t.Errorf("the start still comes, at %d MB", one.next/mega)
		}
	}
}

func TestALinkGoesOnAsItCame(t *testing.T) {
	s, h := newFar(t, mega), newHere(t)
	const play, file = "/play/https%3A%2F%2Fa.example%2Fkey/Film|One [1080p].mkv", "/files/a%2Fb/Film|One.mkv"
	asked := make(chan string, 8)
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		asked <- r.RequestURI
		if strings.HasPrefix(r.URL.Path, "/play/") {
			w.Header().Set("Location", s.URL+file)
			w.WriteHeader(http.StatusFound)
			return true
		}
		return false
	})
	h.expect(t, s, s.URL+play, 0, mega/2)
	for _, want := range []string{"/play/https%3A%2F%2Fa.example%2Fkey/Film%7COne%20[1080p].mkv", "/files/a%2Fb/Film%7COne.mkv"} {
		if got := <-asked; got != want {
			t.Errorf("the server was asked for %q, want %q", got, want)
		}
	}
}

func TestAPictureTakesLittleOfTheLine(t *testing.T) {
	s, h := newFar(t, 200*mega), newHere(t)
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		http.ServeContent(slowly{counting{w, s}, 50 * mega}, r, "film.mkv", time.Time{}, bytes.NewReader(s.film))
		return true
	})
	h.expect(t, s, s.link(), 0, mega)
	h.untilNobodyReads(t)
	time.Sleep(100 * time.Millisecond)
	before, lines := s.sent.Load(), s.connections.Load()
	for at := range 10 {
		h.glance(t, s, (20+10*at)*mega, 200<<10)
		time.Sleep(50 * time.Millisecond)
	}
	if took := s.sent.Load() - before; took > 10*mega {
		t.Errorf("ten pictures of 200 KB took %d KB", took>>10)
	}
	if more := s.connections.Load() - lines; more > 1 {
		t.Errorf("ten pictures took %d new connections", more)
	}
}

func TestSomebodyWhoOnlyLooksReadsOn(t *testing.T) {
	s, h := newFar(t, 100*mega), newHere(t)
	h.fastLine()
	s.instead(func(http.ResponseWriter, *http.Request) bool {
		time.Sleep(50 * time.Millisecond) // The way there and back.
		return false
	})
	h.expect(t, s, s.link(), 0, mega)
	began := time.Now()
	h.glance(t, s, 40*mega, 20*mega)
	if took := time.Since(began); took > time.Second {
		t.Errorf("20 MB took %v", took)
	}
}

// The pictures of the seek bar begin anywhere, and the next request must not begin inside the one before it.
func TestSomebodyLooksFromAnOddPlace(t *testing.T) {
	s, h := newFar(t, 100*mega), newHere(t)
	h.fastLine()
	s.uneven(func(int) int { return 30 * mega })
	defer time.AfterFunc(20*time.Second, h.CloseClientConnections).Stop()
	for at := range 5 {
		h.glance(t, s, 15*at*mega+1234*at+7, 12*mega)
	}
}

// broken is a connection that dies after so many bytes.
type broken struct {
	http.ResponseWriter
	left int
}

func (b *broken) Write(data []byte) (int, error) {
	if b.left -= len(data); b.left < 0 {
		panic(http.ErrAbortHandler)
	}
	return b.ResponseWriter.Write(data)
}

func TestSomeLookAndSomeWatchAndTheLineIsBad(t *testing.T) {
	s, h := newFar(t, 60*mega), newHere(t)
	h.fastLine()
	var asked atomic.Int64
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		number := int(asked.Add(1))
		w = slowly{w, (10 + number%5*20) * mega}
		if number%6 == 0 {
			w = &broken{w, number * 97_531 % (4 * mega)}
		}
		http.ServeContent(w, r, "film.mkv", time.Time{}, bytes.NewReader(s.film))
		return true
	})
	defer time.AfterFunc(60*time.Second, h.CloseClientConnections).Stop()
	var all sync.WaitGroup
	for viewer := range uint64(6) {
		all.Go(func() {
			dice := rand.New(rand.NewPCG(viewer, 5))
			for range 12 {
				from, count := dice.IntN(50*mega), 1+dice.IntN(6*mega)
				switch dice.IntN(3) {
				case 0:
					h.expect(t, s, s.link(), from, from+count)
				case 1:
					_ = h.watch(t, s, s.link(), from, count).Close()
				default:
					h.glance(t, s, from, count)
				}
			}
		})
	}
	all.Wait()
}

func TestAnotherFilmGetsTheWholeLine(t *testing.T) {
	h, old, next := newHere(t), newFar(t, 200*mega), newFar(t, 20*mega)
	old.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		http.ServeContent(slowly{counting{w, old}, 10 * mega}, r, "film.mkv", time.Time{}, bytes.NewReader(old.film))
		return true
	})
	// The pictures of the seek bar still have the old film open.
	picture := h.look(t, old, 100*mega, 64<<10)
	defer picture.Close()
	h.watch(t, old, old.link(), 0, mega/2).Close()
	h.watch(t, next, next.link(), 0, mega).Close()
	time.Sleep(200 * time.Millisecond)
	before := old.sent.Load()
	time.Sleep(time.Second)
	if more := old.sent.Load() - before; more > mega {
		t.Errorf("%d KB of the old film came while the next one played", more>>10)
	}
}

func TestTheNewFilmIsAskedOnce(t *testing.T) {
	h, old, next := newHere(t), newFar(t, 20*mega), newFar(t, 200*mega)
	next.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		http.ServeContent(slowly{counting{w, next}, 10 * mega}, r, "film.mkv", time.Time{}, bytes.NewReader(next.film))
		return true
	})
	// The pictures of the seek bar still have the old film open.
	picture := h.look(t, old, 10*mega, 64<<10)
	defer picture.Close()
	h.watch(t, old, old.link(), 0, mega/2).Close()
	// The player reads what the film is, closes it, and begins.
	h.watch(t, next, next.link(), 0, mega/4).Close()
	time.Sleep(50 * time.Millisecond)
	h.watch(t, next, next.link(), mega/4, mega).Close()
	next.mu.Lock()
	defer next.mu.Unlock()
	var asks []string
	for _, ask := range next.asks {
		if strings.HasPrefix(ask, "/files/") && !strings.Contains(ask, "bytes=20") {
			asks = append(asks, ask)
		}
	}
	if len(asks) != 1 {
		t.Errorf("the beginning was asked for more than once: %q", asks)
	}
}

func TestTheViewerGoesBackWhileTheNextEpisodeGetsReady(t *testing.T) {
	h := newHere(t)
	episode, next, other := newFar(t, 2*mega), newFar(t, 2*mega), newFar(t, 2*mega)
	watch := func(s *far) {
		t.Helper()
		h.expect(t, s, s.link(), 0, mega)
		h.untilNobodyReads(t)
	}
	watch(episode)
	watch(next)
	watch(episode)
	watch(next)
	if first, second := episode.links.Load(), next.links.Load(); first != 1 || second != 1 {
		t.Errorf("the links were followed %d and %d times", first, second)
	}
	h.links.mu.Lock()
	old := h.links.films[episode.link()]
	h.links.mu.Unlock()
	watch(other)
	h.links.mu.Lock()
	defer h.links.mu.Unlock()
	if h.links.films[episode.link()] != nil || h.links.films[next.link()] == nil {
		t.Error("only the film that was read last has to stay")
	}
	if old.ctx.Err() == nil {
		t.Error("something of the old film still works")
	}
}

func TestALinkToTheOwnNetwork(t *testing.T) {
	s := newFar(t, 2*mega)
	links := New(true)
	defer links.Close()
	began := time.Now()
	answer := httptest.NewRecorder()
	r := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/link/"+url.PathEscape(s.link())+"/a.mkv", nil)
	links.ServeHTTP(answer, r)
	if answer.Code != http.StatusTemporaryRedirect || s.connections.Load() != 0 {
		t.Errorf("got status %d after %d connections", answer.Code, s.connections.Load())
	}
	if took := time.Since(began); took > time.Second {
		t.Errorf("the player had to wait %v", took)
	}
}

func TestTheLinkLeadsToAnotherFilmLater(t *testing.T) {
	s, h := newFar(t, 90*mega), newHere(t)
	film := h.watch(t, s, s.link(), 0, mega)
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		http.ServeContent(w, r, "film.mkv", time.Time{}, bytes.NewReader(s.film[mega:]))
		return true
	})
	// The request that goes on still brings the film that it was asked for. The next one would not.
	s.CloseClientConnections()
	got, err := io.ReadAll(film)
	if err == nil {
		t.Errorf("got %d bytes of a film that isn't the same any more", len(got))
	}
	if !bytes.Equal(got, s.film[mega:mega+len(got)]) {
		t.Error("two films were mixed")
	}
}

func TestAServerAllowsOneConnection(t *testing.T) {
	s, h := newFar(t, 40*mega), newHere(t)
	// Get the index first, so the second connection is tried for the hungry player.
	h.expect(t, s, s.link(), len(s.film)-tailSize, len(s.film))
	var open, refused atomic.Int64
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		defer open.Add(-1)
		if open.Add(1) > 1 {
			refused.Add(1)
			http.Error(w, "one at a time", http.StatusTooManyRequests)
			return true
		}
		http.ServeContent(slowly{w, 8 * mega}, r, "film.mkv", time.Time{}, bytes.NewReader(s.film))
		return true
	})
	h.watchHungry(t, s, 0, 40*mega)
	if got := refused.Load(); got != 1 {
		t.Errorf("the server refused %d extra connections", got)
	}
}

// slowly sends so many bytes a second.
type slowly struct {
	http.ResponseWriter
	speed int
}

func (s slowly) Write(data []byte) (int, error) {
	time.Sleep(time.Duration(float64(len(data)) / float64(s.speed) * float64(time.Second)))
	return s.ResponseWriter.Write(data)
}

func TestAServerGivesEachConnectionOnlySoMuch(t *testing.T) {
	if testing.Short() {
		t.Skip("takes some seconds")
	}
	s, h := newFar(t, 120*mega), newHere(t)
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		http.ServeContent(slowly{w, 4 * mega}, r, "film.mkv", time.Time{}, bytes.NewReader(s.film))
		return true
	})
	began := time.Now()
	h.watchHungry(t, s, 0, 100*mega)
	if took := time.Since(began); took > 20*time.Second {
		t.Errorf("one connection would need 25 seconds, and this took %v", took)
	}
}

func TestAskingForParts(t *testing.T) {
	s, h := newFar(t, 3*mega), newHere(t)
	h.expect(t, s, s.link(), 0, 1)
	size := len(s.film)
	for part, want := range map[string]struct {
		status   int
		from, to int
	}{
		"":                               {200, 0, size},
		"0-":                             {206, 0, size},
		"-100":                           {206, size - 100, size},
		"5-5":                            {206, 5, 6},
		fmt.Sprintf("%d-", size-1):       {206, size - 1, size},
		fmt.Sprintf("7-%d", size*2):      {206, 7, size},
		fmt.Sprintf("%d-", size):         {416, 0, 0},
		"9-5":                            {200, 0, size},
		"0-1,5-6":                        {200, 0, size},
		"99999999999999999999999999999-": {200, 0, size},
	} {
		answer := h.ask(t, s.link(), part)
		got, err := io.ReadAll(answer.Body)
		if answer.StatusCode != want.status || err != nil || !bytes.Equal(got, s.film[want.from:want.to]) {
			t.Errorf("%q: got status %d, %d bytes and %v", part, answer.StatusCode, len(got), err)
		}
	}
}

func TestManyReadersEverywhere(t *testing.T) {
	s, h := newFar(t, 150*mega), newHere(t)
	var all sync.WaitGroup
	for reader := range 8 {
		all.Go(func() {
			dice := rand.New(rand.NewPCG(uint64(reader), 1))
			for range 12 {
				from := dice.IntN(len(s.film) - 3*mega)
				h.expect(t, s, s.link(), from, from+1+dice.IntN(3*mega))
			}
		})
	}
	all.Wait()
	f, err := h.links.film(s.link(), true)
	if err != nil {
		t.Fatal(err)
	}
	defer h.links.giveBack(f)
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.readers) != 0 || len(f.blocks) > mostBlocks+mostBlocks/2 {
		t.Errorf("%d readers and %d MB are left", len(f.readers), len(f.blocks)*blockSize/mega)
	}
}

func TestSomebodyWritesAnAddressThatIsNoLink(t *testing.T) {
	h := newHere(t)
	for _, path := range []string{"/link", "/link/", "/link/%zz/a", "/link/file%3A%2F%2F%2Fc%3A%2Fa/a", "/link/%2Fetc/a", "/link/ftp%3A%2F%2Fa.example%2Fa/a"} {
		answer := httptest.NewRecorder()
		h.links.ServeHTTP(answer, &http.Request{Method: http.MethodGet, URL: &url.URL{Path: path, RawPath: path}, Header: http.Header{}})
		if answer.Code != http.StatusBadRequest {
			t.Errorf("%s: got status %d", path, answer.Code)
		}
	}
}

// uneven lets a server give every connection its own speed. The first one that brings the film is number 1.
func (s *far) uneven(speed func(connection int) int) {
	var mu sync.Mutex
	numbers := map[string]int{}
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		mu.Lock()
		if numbers[r.RemoteAddr] == 0 {
			numbers[r.RemoteAddr] = len(numbers) + 1
		}
		number := numbers[r.RemoteAddr]
		mu.Unlock()
		http.ServeContent(slowly{counting{w, s}, speed(number)}, r, "film.mkv", time.Time{}, bytes.NewReader(s.film))
		return true
	})
}

func TestTheConnectionInFrontOfTheViewerCrawls(t *testing.T) {
	if testing.Short() {
		t.Skip("takes some seconds")
	}
	s, h := newFar(t, 200*mega), newHere(t)
	s.uneven(func(connection int) int {
		if connection == 1 {
			return 200 << 10
		}
		return 4 * mega
	})
	began := time.Now()
	h.watchHungry(t, s, 0, 4*mega)
	// That connection alone needs 20 seconds.
	if took := time.Since(began); took > 5*time.Second {
		t.Errorf("it took %v", took)
	}
}

func TestEveryConnectionIsSlow(t *testing.T) {
	if testing.Short() {
		t.Skip("takes some seconds")
	}
	s, h := newFar(t, 200*mega), newHere(t)
	s.uneven(func(int) int { return 500 << 10 })
	began := time.Now()
	h.watchHungry(t, s, 100*mega, 6*mega)
	// One connection alone needs 12 seconds.
	if took := time.Since(began); took > 7500*time.Millisecond {
		t.Errorf("it took %v", took)
	}
	if open := s.connections.Load(); open > 12 {
		t.Errorf("the server saw %d connections", open)
	}
}

func TestTheConnectionInFrontOfTheViewerFallsSilent(t *testing.T) {
	if testing.Short() {
		t.Skip("takes some seconds")
	}
	s, h := newFar(t, 100*mega), newHere(t)
	var asked atomic.Int64
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") || asked.Add(1) != 1 {
			return false
		}
		w.Header().Set("Content-Range", fmt.Sprintf("bytes 0-%d/%d", 8*mega-1, len(s.film)))
		w.Header().Set("Content-Length", fmt.Sprint(8*mega))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(s.film[:mega+1000])
		w.(http.Flusher).Flush()
		<-r.Context().Done()
		return true
	})
	began := time.Now()
	h.watch(t, s, s.link(), 0, 3*mega).Close()
	if took := time.Since(began); took > stuckTime+time.Second {
		t.Errorf("it took %v", took)
	}
}

func TestAFastServerIsNotAskedForMoreConnections(t *testing.T) {
	s, h := newFar(t, 200*mega), newHere(t)
	s.uneven(func(int) int { return 40 * mega })
	h.watchHungry(t, s, 0, 80*mega)
	// The link, the start, the end, and one that goes on before another one is through.
	if open := s.connections.Load(); open > 4 {
		t.Errorf("the server saw %d connections", open)
	}
	if sent := s.sent.Load(); sent > 80*mega+aheadMost+runSize+mega {
		t.Errorf("the server had to send %d MB", sent/mega)
	}
}
