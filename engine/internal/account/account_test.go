package account

import (
	"context"
	"errors"
	"math"
	"net/http"
	"sync"
	"testing"
	"time"
)

// place is a site in the test. Every question waits until the test lets it go on, if it has a door.
type place struct {
	mu     sync.Mutex
	codes  []chan Code
	asks   int
	renew  func(ctx context.Context) (Tokens, error)
	gotten Tokens
}

func (s *place) Code(context.Context) (Code, error) {
	s.mu.Lock()
	door := s.codes[s.asks]
	s.asks++
	s.mu.Unlock()
	return <-door, nil
}

func (s *place) Tokens(context.Context, string) (Tokens, error) {
	if s.gotten.areWhole() {
		return s.gotten, nil
	}
	return Tokens{}, ErrNotYet
}
func (s *place) Renew(ctx context.Context, _ string) (Tokens, error) { return s.renew(ctx) }
func (s *place) Revoke(context.Context, string) error                { return nil }
func (s *place) Who(context.Context, string) (Who, error)            { return Who{ID: "1", Name: "somebody"}, nil }
func (s *place) HasPage(string) bool                                 { return true }

type desk struct {
	*Account
	mu    sync.Mutex
	kept  Kept
	saves int
	full  bool // The disk.
	stop  context.CancelFunc
	work  sync.WaitGroup
}

func newDesk(t *testing.T, s Site, kept Kept) *desk {
	d := &desk{kept: kept}
	life, stop := context.WithCancel(context.Background())
	d.stop = stop
	d.Account = New(Config{
		Site: s, Kept: &d.kept, Lock: &d.mu, Joined: func(bool) {}, Forget: func() error { return nil },
		Save: func() error {
			if d.full {
				return errors.New("no room")
			}
			d.saves++
			return nil
		},
		Life: life, Work: &d.work, Now: time.Now, Sleep: func(ctx context.Context, _ time.Duration) bool { return Sleep(ctx, time.Millisecond) },
	})
	t.Cleanup(func() { stop(); d.work.Wait() })
	return d
}

func (d *desk) status() Status {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.Status()
}

func codeOf(shown string) Code {
	return Code{Device: shown, Shown: shown, URL: "https://example.com", Life: time.Minute, Every: time.Second}
}

func TestOnlyTheLastTryCounts(t *testing.T) {
	s := &place{codes: []chan Code{make(chan Code), make(chan Code), make(chan Code)}}
	d := newDesk(t, s, Kept{})
	ask := func() chan error {
		done := make(chan error, 1)
		go func() { done <- d.Connect(context.Background()) }()
		for {
			s.mu.Lock()
			asks := s.asks
			s.mu.Unlock()
			if asks > 0 && len(s.codes) >= asks {
				return done
			}
			time.Sleep(time.Millisecond)
		}
	}
	first := ask()
	for s.mu.Lock(); s.asks != 1; s.mu.Lock() {
		s.mu.Unlock()
	}
	s.mu.Unlock()
	second := make(chan error, 1)
	go func() { second <- d.Connect(context.Background()) }()
	s.codes[1] <- codeOf("second")
	if err := <-second; err != nil || d.status().Code != "second" {
		t.Fatal(err, d.status())
	}
	s.codes[0] <- codeOf("first")
	if err := <-first; err != nil || d.status().Code != "second" {
		t.Error("an old code took the place of the new one:", err, d.status())
	}

	third := make(chan error, 1)
	go func() { third <- d.Connect(context.Background()) }()
	for d.status().State == "waiting" {
		time.Sleep(time.Millisecond)
	}
	if err := d.Leave(); err != nil {
		t.Fatal(err)
	}
	s.codes[2] <- codeOf("third")
	if err := <-third; err != nil || d.status().State != "off" {
		t.Error("a code came back after the goodbye:", err, d.status())
	}
}

func old() Kept { return Kept{Access: "old", Refresh: "old", Expires: time.Now().Add(-time.Hour)} }

func TestSavesTheNewTokensAsSoonAsItCan(t *testing.T) {
	s := &place{renew: func(context.Context) (Tokens, error) { return Tokens{"new", "new", 3600 * 24 * 30}, nil }}
	d := newDesk(t, s, old())
	d.full = true
	use := func() (used string) {
		if err := d.Use(0, func(token string) error { used = token; return nil }); err != nil {
			t.Error(err)
		}
		return used
	}
	if used := use(); used != "new" || d.saves != 0 {
		t.Fatal(used, d.saves)
	}
	d.full = false
	use()
	use()
	if d.saves != 1 {
		t.Errorf("saved %d times: the disk has a token that is dead", d.saves)
	}
}

func TestGetsTheNewTokensWhenTheAppCloses(t *testing.T) {
	begun, goOn := make(chan struct{}), make(chan struct{})
	s := &place{renew: func(ctx context.Context) (Tokens, error) {
		close(begun)
		select {
		case <-goOn:
			return Tokens{"new", "new", 3600 * 24 * 30}, nil
		case <-ctx.Done():
			return Tokens{}, ctx.Err()
		}
	}}
	d := newDesk(t, s, old())
	wait := make(chan struct{})
	d.Sleep = func(ctx context.Context, _ time.Duration) bool {
		select {
		case <-wait:
			return true
		case <-ctx.Done():
			return false
		}
	}
	done := make(chan error)
	go func() { done <- d.Use(0, func(string) error { return nil }) }()
	<-begun
	d.stop()
	time.Sleep(10 * time.Millisecond)
	close(goOn)
	if err := <-done; err != nil || d.kept.Refresh != "new" {
		t.Error("the site ended the old tokens, and the new ones are lost:", err, d.kept)
	}
}

func TestDoesNotWaitForeverWhenTheAppCloses(t *testing.T) {
	begun := make(chan struct{})
	s := &place{renew: func(ctx context.Context) (Tokens, error) { close(begun); <-ctx.Done(); return Tokens{}, ctx.Err() }}
	d := newDesk(t, s, old())
	done := make(chan error)
	go func() { done <- d.Use(0, func(string) error { return nil }) }()
	<-begun
	d.stop()
	select {
	case err := <-done:
		if err == nil {
			t.Error("tokens out of nothing")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("the app can't close")
	}
}

func TestIsNotUsedForAnotherConnection(t *testing.T) {
	d := newDesk(t, &place{}, Kept{Access: "a", Refresh: "a", Expires: time.Now().Add(48 * time.Hour)})
	if err := d.Use(1, func(string) error { t.Error("it went out"); return nil }); !errors.Is(err, ErrAgain) {
		t.Error(err)
	}
	// It changes hands between the refused question and the second one.
	err := d.Use(0, func(token string) error {
		if token != "a" {
			t.Error("it went out with", token)
		}
		d.mu.Lock()
		d.turn, d.kept.Access = 1, "b"
		d.mu.Unlock()
		return &Refusal{Status: http.StatusUnauthorized}
	})
	if !errors.Is(err, ErrAgain) {
		t.Error(err)
	}
}

func TestLongTimesStayInTheFuture(t *testing.T) {
	for _, n := range []int64{math.MaxInt64, 1e10, 3601} {
		if d := Seconds(n, time.Hour); d != time.Hour {
			t.Errorf("%d became %v", n, d)
		}
	}
	if d := Seconds(-5, time.Hour); d != 0 {
		t.Error(d)
	}
	if d := waitOf(http.Header{"Retry-After": {"9223372036854775807"}}); d != longestWait {
		t.Error(d)
	}
	d := newDesk(t, &place{}, Kept{})
	d.take(Tokens{"a", "a", math.MaxInt64})
	if !d.kept.Expires.After(time.Now()) {
		t.Error("it is over before it begins:", d.kept.Expires)
	}
}
