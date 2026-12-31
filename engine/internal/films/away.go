package films

import (
	"context"
	"sync"
	"time"
)

// away remembers that TMDB was out of reach a moment ago, so that not every question waits for it in vain. Now and then one of
// them goes out all the same, and somebody who presses "try again" gets a real answer.
type away struct {
	mu    sync.Mutex
	until time.Time
	next  time.Time // From then on one may look whether it is back.
	look  chan struct{}
}

// isQuiet tells whether a question has no use at the moment.
func (a *away) isQuiet() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	now := time.Now()
	return now.Before(a.until) && now.Before(a.next) && a.look == nil
}

// enter lets a question out, and whoever asks tells when it is over. While one looks whether TMDB is back, the others wait for
// what it hears: a page asks for many things at once, and it is of no use when only one of them comes.
func (a *away) enter(ctx context.Context) (leave func(), err error) {
	for {
		a.mu.Lock()
		now := time.Now()
		if !now.Before(a.until) {
			a.mu.Unlock()
			return func() {}, nil
		}
		look := a.look
		if look == nil {
			defer a.mu.Unlock()
			if now.Before(a.next) {
				return nil, errAway
			}
			look = make(chan struct{})
			a.look = look
			return func() {
				a.mu.Lock()
				defer a.mu.Unlock()
				a.look = nil
				close(look)
			}, nil
		}
		a.mu.Unlock()
		select {
		case <-look:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
}

func (a *away) hears(isAway bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.until = time.Time{}
	if isAway {
		now := time.Now()
		a.until, a.next = now.Add(quietTime), now.Add(lookTime)
	}
}
