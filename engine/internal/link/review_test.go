// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
// SPDX-License-Identifier: MIT

package link

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (do roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return do(r) }

func replyTo(r *http.Request, status int) *http.Response {
	return &http.Response{Request: r, Header: make(http.Header), StatusCode: status, Body: http.NoBody}
}

func TestLastReply(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var tries atomic.Int32
		client := http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
			if tries.Add(1) == placeTries {
				return replyTo(r, 429), nil
			}
			<-r.Context().Done()
			// The cancelled request takes longer to leave than the next one takes to answer.
			time.Sleep(time.Second)
			return nil, r.Context().Err()
		})}
		f := newFilm(client, "", newGate())
		defer f.close()
		f.size, f.place = 2*mega, "http://127.0.0.1/"
		if _, err := f.join(0, blockSize, true); err != nil {
			t.Fatal(err)
		}
		time.Sleep(placeTime + time.Second)
		synctest.Wait()
		if f.count.refused != 1 || len(f.runs) != 0 || f.count.open != 0 || f.guests.open != 0 {
			t.Fatalf("refusals %d, runs %d, open %d, guests %d", f.count.refused, len(f.runs), f.count.open, f.guests.open)
		}
	})
}

func TestGuestOpening(t *testing.T) {
	for _, how := range []string{"turn", "quiet", "timeout", "player"} {
		t.Run(how, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				l := New(false)
				defer l.Close()
				const address = "http://127.0.0.1/"
				var calls atomic.Int32
				l.client.Transport = roundTrip(func(r *http.Request) (*http.Response, error) {
					if calls.Add(1) == 1 && how == "player" {
						return replyTo(r, 503), nil
					}
					a := replyTo(r, 206)
					a.Header.Set("Content-Range", fmt.Sprintf("bytes 0-%d/%d", mega-1, mega))
					a.Body = io.NopCloser(bytes.NewReader(make([]byte, mega)))
					return a, nil
				})
				l.guests.enter(time.Now())
				ask := func(query string) *httptest.ResponseRecorder {
					w := httptest.NewRecorder()
					r := httptest.NewRequest(http.MethodHead, Path(address)+query, nil)
					l.ServeHTTP(w, r)
					return w
				}
				done := make(chan *httptest.ResponseRecorder, 1)
				go func() { done <- ask("?" + Glance) }()
				time.Sleep(refusedTime + time.Second)
				if calls.Load() != 0 {
					t.Fatal("guest skipped the line")
				}
				want := 200
				switch how {
				case "turn":
					l.guests.leave()
				case "quiet":
					l.guests.refused(time.Now())
					want = 503
				case "timeout":
					time.Sleep(openTime)
					want = 503
				case "player":
					if got := ask("").Code; got != 200 {
						t.Errorf("player got %d after one refusal", got)
					}
				}
				select {
				case w := <-done:
					if w.Code != want || want == 503 && w.Header().Get("Retry-After") == "" {
						t.Errorf("status %d, Retry-After %q", w.Code, w.Header().Get("Retry-After"))
					}
				case <-time.After(2 * guestLook):
					t.Error("guest still waiting")
				}
			})
		})
	}
}

func TestRestEnds(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFilm(http.Client{}, "", newGate())
		defer f.close()
		one := &run{ctx: f.ctx, open: true}
		done := make(chan bool, 1)
		go func() { done <- f.rest(one, time.NewTimer(silentTime)) }()
		time.Sleep(restTime + time.Second)
		select {
		case more := <-done:
			if more {
				t.Error("went on without a reader")
			}
		default:
			t.Error("still resting")
		}
	})
}

// A film in memory, so the tests can let a request come to rest before the next reader arrives.
func readyFilm(t *testing.T) *film {
	t.Helper()
	data := make([]byte, 48*mega)
	client := http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		from, to, _ := part(r.Header.Get("Range"), int64(len(data)))
		a := replyTo(r, 206)
		a.Header.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", from, to-1, len(data)))
		a.Body = io.NopCloser(bytes.NewReader(data[from:to]))
		return a, nil
	})}
	f := newFilm(client, "http://127.0.0.1/", newGate())
	f.size, f.place = int64(len(data)), f.address
	t.Cleanup(f.close)
	return f
}

func readFrom(t *testing.T, f *film, from, to int64, guest bool) *reader {
	t.Helper()
	r, err := f.join(from, to, guest)
	if err != nil {
		t.Fatal(err)
	}
	synctest.Wait()
	return r
}

func TestOneConnectionShared(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := readyFilm(t)
		f.most = 1
		// The first request is still arriving when the second reader joins.
		client := f.client.Transport
		pause, resume := io.Pipe()
		f.client.Transport = roundTrip(func(r *http.Request) (*http.Response, error) {
			a, err := client.RoundTrip(r)
			if err == nil && r.Header.Get("Range") == "bytes=0-" {
				a.Body = io.NopCloser(io.MultiReader(io.LimitReader(a.Body, mega), pause, a.Body))
			}
			return a, err
		})
		player := readFrom(t, f, 0, everything, false)
		part := readFrom(t, f, 40*mega, 41*mega, false)
		f.advance(player, mega)
		_ = resume.Close()
		synctest.Wait()
		if !f.has(part.pos) {
			t.Error("the player reclaimed the only connection ahead of the partial reader")
		}
		if err := f.send(f.ctx, io.Discard, player, mega, 32*mega); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		if f.count.place > 3 {
			t.Errorf("asked %d times for two readers", f.count.place)
		}
	})
}

func TestPlayerTakesOver(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := readyFilm(t)
		guest := readFrom(t, f, 0, everything-1, true)
		if f.guests.open != 1 {
			t.Fatal("guest did not hold the line")
		}
		one := f.runs[0]
		readFrom(t, f, mega, everything, false)
		f.leave(guest)
		if one.isGuest || !one.open || f.guests.open != 0 || f.count.place != 1 {
			t.Error("player did not take over the open request and release the line")
		}
		f.close()
		synctest.Wait()
		if f.guests.open != 0 {
			t.Error("guest left twice")
		}
	})
}

func TestPlayerRefusedBesideAGuest(t *testing.T) {
	for _, err := range []error{refusal(429), refusal(403), errNotice} {
		f := newFilm(http.Client{}, "", newGate())
		f.size = 20 * mega
		f.notBefore = time.Now().Add(30 * time.Second)
		player := &run{ctx: f.ctx}
		ctx, stop := context.WithCancel(f.ctx)
		f.runs = []*run{player, {isGuest: true, ctx: ctx, stop: stop}}
		wait, retry := f.goesOn(player, err, 1, 0, new(int))
		if !retry || f.most != mostRuns || ctx.Err() == nil || !errors.Is(err, refusal(403)) && wait < 29*time.Second {
			t.Errorf("%v: retry %v, wait %v, limit %d, guest stopped %v", err, retry, wait, f.most, ctx.Err() != nil)
		}
		stop()
		f.close()
	}
}

func TestGuestLeavesTheLinkAlone(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := readyFilm(t)
		f.place = ""
		one := &run{isGuest: true, ctx: f.ctx, end: blockSize}
		_ = f.ask(one)
		if f.links != 0 || f.count.link != 0 || f.place != "" {
			t.Error("guest refreshed the place")
		}
	})
}

func TestPlayingThroughPictures(t *testing.T) {
	s, h := newFar(t, 80*mega), newHere(t)
	h.fastLine()
	film := h.watch(t, s, s.link(), 0, mega)
	defer film.Close()
	for _, at := range []int{32, 40, 48} {
		// Name an end so the guest can't start another request as it closes.
		r := httptest.NewRequest(http.MethodGet, Path(s.link())+"?"+Glance, nil)
		r.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", at*mega, at*mega+almostDone-1))
		w := httptest.NewRecorder()
		h.links.ServeHTTP(w, r)
		if w.Code != 206 || !bytes.Equal(w.Body.Bytes(), s.film[at*mega:at*mega+almostDone]) {
			t.Fatal("the picture didn't arrive")
		}
	}
	before := s.files()
	got := make([]byte, 55*mega)
	if _, err := io.ReadFull(film, got); err != nil || !bytes.Equal(got, s.film[mega:56*mega]) {
		t.Fatal("the film changed at a picture")
	}
	if more := s.files() - before; more != 0 {
		t.Errorf("the player asked again %d times", more)
	}
}

func TestLongCachedStretch(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := readyFilm(t)
		readFrom(t, f, 12*mega, 18*mega, true)
		player := readFrom(t, f, 0, everything, false)
		if err := f.send(f.ctx, io.Discard, player, 0, 32*mega); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		if f.count.place != 3 || f.count.bytes != 32*mega {
			t.Errorf("asked %d times for %d bytes", f.count.place, f.count.bytes)
		}
	})
}

func TestRestBehindAnotherRun(t *testing.T) {
	f := newFilm(http.Client{}, "", newGate())
	defer f.close()
	f.size = 40 * mega
	one := &run{ctx: f.ctx, next: runSize, end: runSize, open: true}
	f.runs = []*run{one, {next: runSize, end: 2 * runSize}}
	f.supply(&reader{pos: runSize, end: f.size, width: 1})
	if one.open {
		t.Error("still resting where another request took over")
	}
}

func TestTailAndGuests(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := readyFilm(t)
		f.size, f.place = 0, ""
		readFrom(t, f, 0, everything, true)
		if f.count.place != 0 {
			t.Error("guest asked for the end")
		}
		f.runs = []*run{{ctx: f.ctx}, {ctx: f.ctx}}
		_, retry := f.goesOn(f.runs[1], refusal(429), 1, 0, new(int))
		if retry || f.most != 1 || !f.isNarrow || f.guests.quietFor(time.Now()) > 0 {
			t.Error("two connections should narrow this film alone")
		}
	})
}

func TestQuietAfterSomeBytes(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := readyFilm(t)
		f.client.Transport = roundTrip(func(r *http.Request) (*http.Response, error) {
			if r.Header.Get("Range") != fmt.Sprintf("bytes=0-%d", almostDone-1) {
				return replyTo(r, 429), nil
			}
			a := replyTo(r, 206)
			a.Header.Set("Content-Range", fmt.Sprintf("bytes 0-%d/%d", almostDone-1, f.size))
			a.Body = io.NopCloser(bytes.NewReader(make([]byte, blockSize)))
			return a, nil
		})
		readFrom(t, f, 0, everything, true)
		if f.guests.pause != quietFirst {
			t.Error("partial answer erased the refusal")
		}
		f.guests.worked()
		time.Sleep(quietFirst)
		f.guests.refused(time.Now())
		if f.guests.pause != 2*quietFirst {
			t.Error("an answer during the pause erased the refusal")
		}
	})
}

func TestLongerRetryAfterStands(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := readyFilm(t)
		a := replyTo(httptest.NewRequest(http.MethodGet, "/", nil), 429)
		a.Header.Set("Retry-After", "30")
		_ = f.learn(&run{}, a, 0)
		a.Header.Del("Retry-After")
		a.StatusCode = 503
		_ = f.learn(&run{}, a, 0)
		if time.Until(f.notBefore) != 30*time.Second {
			t.Error("the second refusal shortened the first wait")
		}
		began := time.Now()
		if err := f.ask(&run{ctx: f.ctx, end: blockSize}); err != nil || time.Since(began) != 30*time.Second {
			t.Error("a replacement request missed the wait")
		}
	})
}

type brokenBlock struct{}

func (brokenBlock) Read(p []byte) (int, error) { return len(p), io.ErrUnexpectedEOF }

func TestEndOfResponse(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := readyFilm(t)
		f.client.Transport = roundTrip(func(r *http.Request) (*http.Response, error) {
			a := replyTo(r, 206)
			a.Header.Set("Content-Range", fmt.Sprintf("bytes 0-%d/%d", runSize-1, f.size))
			if r.Header.Get("Range") == "bytes=0-" {
				a.Body = io.NopCloser(bytes.NewReader(make([]byte, runSize)))
			} else {
				a.Body = io.NopCloser(brokenBlock{})
			}
			return a, nil
		})
		one := &run{ctx: f.ctx, open: true, end: runSize}
		began := time.Now()
		if err := f.ask(one); err != nil || time.Since(began) != 0 || one.next != runSize {
			t.Errorf("capped answer ended after %v at %d, error %v", time.Since(began), one.next, err)
		}
		clear(f.blocks)
		if err := f.ask(&run{ctx: f.ctx, end: runSize}); err == nil || f.blocks[1] != nil {
			t.Error("a broken connection left an empty block")
		}
	})
}

func TestPlayerStoppedWaiting(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := readyFilm(t)
		r := &reader{end: f.size, width: 1}
		f.readers = []*reader{r}
		go func() { _, _ = f.next(f.ctx, r) }()
		synctest.Wait()
		if !f.playerWaits() {
			t.Fatal("player did not wait")
		}
		f.mu.Lock()
		f.blocks[0] = &block{data: make([]byte, blockSize), filled: blockSize}
		f.news.Broadcast()
		f.mu.Unlock()
		synctest.Wait()
		if f.playerWaits() {
			t.Error("player has data and still blocks guests")
		}
	})
}
