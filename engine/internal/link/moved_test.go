package link

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// moves lets the server that has the film fall silent, while the link leads to a new one. It tells how often the link
// was asked since.
func (s *far) moves(isSilent func(path string) bool) *atomic.Int64 {
	asked := &atomic.Int64{}
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			asked.Add(1)
			http.Redirect(w, r, "/files/new.mkv", http.StatusFound)
			return true
		}
		if isSilent(r.URL.Path) {
			<-r.Context().Done()
			return true
		}
		return false
	})
	return asked
}

func isOld(path string) bool { return path == "/files/film.mkv" }

// firstByte is how long somebody waits who opens the film at this place.
func (h *here) firstByte(t *testing.T, s *far, from int) time.Duration {
	t.Helper()
	began := time.Now()
	answer := h.ask(t, s.link(), fmt.Sprintf("%d-", from))
	one := make([]byte, 1)
	if _, err := io.ReadFull(answer.Body, one); err != nil {
		t.Fatal(err)
	}
	_ = answer.Body.Close()
	if one[0] != s.film[from] {
		t.Fatal("not the film")
	}
	return time.Since(began)
}

func TestAPlaceThatFallsSilentIsLeftSoon(t *testing.T) {
	t.Parallel()
	s, h := newFar(t, 64*mega), newHere(t)
	h.firstByte(t, s, 0)
	s.moves(isOld)
	if took := h.firstByte(t, s, 40*mega); took > 12*time.Second {
		t.Errorf("the viewer waited %v for a film that another server has", took.Round(time.Second))
	}
}

// waits brings a film to where its link was asked so often that the next question is a minute away.
func (h *here) waits(t *testing.T, s *far) *film {
	t.Helper()
	h.firstByte(t, s, 0)
	h.untilNobodyReads(t)
	h.links.mu.Lock()
	f := h.links.films[s.link()]
	h.links.mu.Unlock()
	f.mu.Lock()
	defer f.mu.Unlock()
	// What still comes for the first reader would find the place again.
	for len(f.runs) > 0 {
		f.news.Wait()
	}
	f.place, f.links, f.asked, f.sent = "", 4, time.Now(), time.Now().Add(-time.Minute)
	return f
}

// leaves opens the film at a place that isn't here, and goes after so long.
func (h *here) leaves(t *testing.T, s *far, after time.Duration) {
	t.Helper()
	ctx, leave := context.WithTimeout(t.Context(), after)
	defer leave()
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, h.URL+Path(s.link()), nil)
	if err != nil {
		t.Fatal(err)
	}
	r.Header.Set("Range", fmt.Sprintf("bytes=%d-", 40*mega))
	if answer, err := h.Client().Do(r); err == nil {
		_, _ = io.Copy(io.Discard, answer.Body)
		_ = answer.Body.Close()
	}
	h.untilNobodyReads(t)
}

func TestWhoeverOpensAStrandedFilmAgainDoesNotWait(t *testing.T) {
	t.Parallel()
	s, h := newFar(t, 64*mega), newHere(t)
	f := h.waits(t, s)
	before := s.links.Load()
	// The first one stays in the pause, and the pause of the one who opened it before counts from now on.
	f.mu.Lock()
	f.sent = time.Now()
	f.mu.Unlock()
	h.leaves(t, s, 300*time.Millisecond)
	if asked := s.links.Load() - before; asked != 0 {
		t.Fatalf("the link was asked %d times a moment after the last question", asked)
	}
	f.mu.Lock()
	f.sent = time.Now().Add(-time.Minute)
	f.mu.Unlock()
	if took := h.firstByte(t, s, 40*mega); took > time.Second {
		t.Errorf("the viewer pressed again and still waited %v", took.Round(100*time.Millisecond))
	}
	if asked := s.links.Load() - before; asked != 1 {
		t.Errorf("the link was asked %d times", asked)
	}
}

func TestAQuestionThatWasNeverSentMakesNobodyWaitLonger(t *testing.T) {
	t.Parallel()
	s, h := newFar(t, 64*mega), newHere(t)
	f := h.waits(t, s)
	f.mu.Lock()
	f.sent = time.Now()
	links, asked, count := f.links, f.asked, f.count.link
	f.mu.Unlock()
	before := s.links.Load()
	for range 3 {
		h.leaves(t, s, 100*time.Millisecond)
	}
	if more := s.links.Load() - before; more != 0 {
		t.Fatalf("the link was asked %d times", more)
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	for len(f.runs) > 0 {
		f.news.Wait()
	}
	if f.links != links || !f.asked.Equal(asked) || f.count.link != count {
		t.Errorf("the next question comes %v later, as number %d instead of %d", f.asked.Sub(asked), f.links, links)
	}
}

func TestWhoeverOpensTheFilmAgainStillWaitsForWhatTheServerAsked(t *testing.T) {
	t.Parallel()
	s, h := newFar(t, 64*mega), newHere(t)
	f := h.waits(t, s)
	f.mu.Lock()
	f.notBefore = time.Now().Add(2 * time.Second)
	f.mu.Unlock()
	h.leaves(t, s, 300*time.Millisecond)
	if took := h.firstByte(t, s, 40*mega); took < 1200*time.Millisecond || took > 3*time.Second {
		t.Errorf("the server asked for two seconds, and the film came after %v", took.Round(100*time.Millisecond))
	}
}

// The hidden player opens the new place before it closes the old one, and it doesn't read on there.
func TestTheNextPictureDoesNotWaitForTheOneBefore(t *testing.T) {
	t.Parallel()
	s, h := newFar(t, 100*mega), newHere(t)
	h.watch(t, s, s.link(), 0, mega)
	before := h.look(t, s, 20*mega, 2*mega)
	defer before.Close()
	for i := range 2 {
		began := time.Now()
		h.look(t, s, (40+20*i)*mega, 2*mega)
		// The line lets one more request through every so often.
		if took := time.Since(began); took > 6*time.Second {
			t.Fatalf("picture %d came after %v", i+2, took.Round(100*time.Millisecond))
		}
	}
}
