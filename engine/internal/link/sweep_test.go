package link

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func TestAHugeWaitIsNotNoWait(t *testing.T) {
	for said, want := range map[string]time.Duration{"7": 7 * time.Second, "9300000000": longestWait, "-3": 0, "soon": 0} {
		header := http.Header{}
		header.Set("Retry-After", said)
		if got := retryAfter(header); got != want {
			t.Errorf("a server that says %q is left alone for %v, not for %v", said, got, want)
		}
	}
}

func TestWhatIsForgottenBeforeAReaderIsAskedForAgain(t *testing.T) {
	const from = 100 * mega
	f := &film{size: 1 << 30, blocks: map[int64]*block{}}
	// The player left this place behind, so it looks only one block ahead now. Before that it had eight ready.
	r := &reader{pos: from, end: 1 << 30, ready: from + 8*blockSize, isBehind: true}
	f.readers = []*reader{r}
	for number := range int64(8) {
		f.blocks[from/blockSize+number] = &block{data: make([]byte, blockSize), filled: blockSize, used: number}
	}
	f.forget()
	if len(f.blocks) == 8 {
		t.Fatal("nothing was forgotten")
	}
	for at := r.pos; at < r.ready; at += blockSize {
		if f.blocks[at/blockSize] == nil {
			t.Fatalf("the reader counts on the bytes from %d, and they are gone", at)
		}
	}
}

// Whoever opens the film again reads its start and its index. After an hour of playing they were asked for once more,
// and the picture under the mouse waited for that.
func TestTheStartAndTheIndexOfAFilmStay(t *testing.T) {
	f := &film{size: 60 << 30, blocks: map[int64]*block{}}
	fill := func(at int64) {
		f.blocks[at/blockSize] = &block{data: make([]byte, blockSize), filled: blockSize}
	}
	guides := []int64{0, headSize - blockSize, f.size - 4*mega, f.size - blockSize}
	for _, at := range guides {
		fill(at)
	}
	fill(headSize)
	fill(f.size / 2)
	f.forget()
	for _, at := range guides {
		if !f.has(at) {
			t.Errorf("the film forgot its place at %d MB", at/mega)
		}
	}
	if len(f.blocks) != len(guides) {
		t.Errorf("%d other blocks stayed", len(f.blocks)-len(guides))
	}
}

func TestAPictureOfALargeFilmIsOneRequest(t *testing.T) {
	for size, want := range map[int64]int64{0: almostDone, 4 << 30: almostDone, 20 << 30: 20 << 30 / pictures, 66 << 30: largestLook} {
		f := &film{size: size}
		if got := f.look(); got != want {
			t.Errorf("a film of %d GB is asked for %d KB, want %d", size>>30, got>>10, want>>10)
		}
	}
}

// A picture was on its way when the film ran dry, and it went on taking its part of the line.
func TestAPictureLeavesTheLineToAFilmThatStandsStill(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := readyFilm(t)
		f.client.Transport = roundTrip(func(r *http.Request) (*http.Response, error) {
			from, to, _ := part(r.Header.Get("Range"), f.size)
			a := replyTo(r, http.StatusPartialContent)
			a.Header.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", from, to-1, f.size))
			slow, _ := io.Pipe()
			context.AfterFunc(r.Context(), func() { _ = slow.CloseWithError(r.Context().Err()) })
			a.Body = slow
			return a, nil
		})
		links := &Links{films: map[string]*film{f.address: f}}
		guest := readFrom(t, f, 20*mega, everything, true)
		if f.guests.open != 1 {
			t.Fatal("the picture did not start")
		}
		links.starve(f.address)
		synctest.Wait()
		if f.guests.open != 0 || len(f.runs) != 0 {
			t.Error("the picture still takes from the line")
		}
		again := func() bool {
			f.mu.Lock()
			f.plan()
			f.mu.Unlock()
			synctest.Wait()
			return f.guests.open == 1
		}
		if again() {
			t.Error("the picture came back at once")
		}
		time.Sleep(starveRest + time.Second)
		if !again() {
			t.Error("the picture never got another turn")
		}
		f.leave(guest)
	})
}

// The bytes at the start are here already, and most of those who open a film go somewhere else after them.
func TestAStartThatIsHereCostsNoRequest(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := readyFilm(t)
		for at := int64(0); at < headSize; at += blockSize {
			f.blocks[at/blockSize] = &block{data: make([]byte, blockSize), filled: blockSize}
		}
		readFrom(t, f, 0, everything, true)
		if f.count.place != 0 {
			t.Errorf("%d requests for a start that was here", f.count.place)
		}
	})
}

func TestARefusedExtraConnectionOwesNoWait(t *testing.T) {
	s, h := newFar(t, 40*mega), newHere(t)
	var open atomic.Int64
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		defer open.Add(-1)
		if open.Add(1) > 1 {
			w.Header().Set("Retry-After", "12")
			http.Error(w, "one at a time", http.StatusTooManyRequests)
			return true
		}
		http.ServeContent(slowly{w, 8 * mega}, r, "film.mkv", time.Time{}, bytes.NewReader(s.film))
		return true
	})
	// The film opens, and the request for its end is the second connection that the server minds.
	h.expect(t, s, s.link(), 0, 4*mega)
	began := time.Now()
	h.expect(t, s, s.link(), 20*mega, 22*mega)
	if took := time.Since(began); took > 6*time.Second {
		t.Errorf("the jump waited %v for a server that only minded a second connection", took.Round(time.Second))
	}
}

func TestABusyServerIsNotAskedFasterBeforeTheFilmOpens(t *testing.T) {
	s, h := newFar(t, 8*mega), newHere(t)
	var asked atomic.Int64
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") {
			return false
		}
		asked.Add(1)
		w.Header().Set("Retry-After", "30")
		http.Error(w, "later", http.StatusTooManyRequests)
		return true
	})
	began := time.Now()
	if answer := h.ask(t, s.link(), "0-"); answer.StatusCode == http.StatusPartialContent {
		t.Fatal("a film came from a server that gave none")
	}
	if took := time.Since(began); took > 3*time.Second {
		t.Errorf("the viewer waited %v to hear that the server wants half a minute", took.Round(time.Second))
	}
	if got := asked.Load(); got > 3 {
		t.Errorf("a server that asked for half a minute was asked %d times", got)
	}
}

func TestABusyServerThatSaysWhenIsAskedThen(t *testing.T) {
	s, h := newFar(t, 8*mega), newHere(t)
	var asked atomic.Int64
	s.instead(func(w http.ResponseWriter, r *http.Request) bool {
		if strings.HasPrefix(r.URL.Path, "/play/") || asked.Add(1) > 1 {
			return false
		}
		w.Header().Set("Retry-After", "2")
		http.Error(w, "in a moment", http.StatusTooManyRequests)
		return true
	})
	began := time.Now()
	h.expect(t, s, s.link(), 0, mega)
	if took := time.Since(began); took < 2*time.Second {
		t.Errorf("a server that asked for two seconds was asked again after %v", took.Round(100*time.Millisecond))
	}
}
