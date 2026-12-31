package link

import (
	"sync"
	"time"
)

const (
	// What the servers are asked for, by everybody: so many requests after a rest, and one more every so often. A server
	// counts what it is asked, and one that got too much refuses the film too. The player never waits, but its requests
	// count, and the last ones are kept for it: a jump takes two.
	lineBurst  = 4
	lineEvery  = 1500 * time.Millisecond
	playerPart = 2
	// After a server said no, only the player asks for so long, and twice as long after the next no.
	quietFirst = time.Minute
	quietMost  = 10 * time.Minute
	// A guest that waits for its turn looks again after so long.
	guestLook = 300 * time.Millisecond
)

// gate keeps everybody who is not the player in line: the sound further on, the pictures of the seek bar, the start of
// the next episode. A server sees one connection for the film, as from any player, and at most one more.
type gate struct {
	mu sync.Mutex
	// One more request is allowed every so often.
	every time.Duration
	// Requests of guests that go on.
	open   int
	tokens float64
	filled time.Time
	// No guest asks before this.
	quiet time.Time
	pause time.Duration
}

func newGate() *gate { return &gate{every: lineEvery, tokens: lineBurst} }

func (g *gate) fill(now time.Time) {
	if !g.filled.IsZero() {
		g.tokens = min(lineBurst, g.tokens+now.Sub(g.filled).Seconds()/g.every.Seconds())
	}
	g.filled = now
}

// enter lets the request of a guest through, or not. Whoever got in has to leave.
func (g *gate) enter(now time.Time) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.fill(now)
	if g.open > 0 || now.Before(g.quiet) || g.tokens < 1+playerPart {
		return false
	}
	g.tokens--
	g.open++
	return true
}

func (g *gate) leave() {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.open--
}

// count notes a request of the player. It never waits, and it takes its place from the guests.
func (g *gate) count(now time.Time) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.fill(now)
	g.tokens = max(g.tokens-1, 0)
}

// refused is told that a server said no, to anybody.
func (g *gate) refused(now time.Time) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if now.Before(g.quiet) {
		return // The same no.
	}
	g.pause = min(max(2*g.pause, quietFirst), quietMost)
	g.quiet = now.Add(g.pause)
}

// worked is told that a guest got what it asked for.
func (g *gate) worked() {
	g.mu.Lock()
	defer g.mu.Unlock()
	if !time.Now().Before(g.quiet) {
		g.pause = 0
	}
}

// quietFor tells how long the guests still have to stay away.
func (g *gate) quietFor(now time.Time) time.Duration {
	g.mu.Lock()
	defer g.mu.Unlock()
	return max(g.quiet.Sub(now), 0)
}
