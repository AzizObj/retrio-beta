package trakt

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"slices"
	"sync"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/account"
	"github.com/rivulet-kodi/rivulet-engine/internal/locked"
)

const (
	// Whoever goes back into a title in its credits doesn't see it a second time.
	onceIn = 6 * time.Hour
	// Whoever is here has begun from the start, and does see it a second time.
	beginning = 10

	firstRest, longestRest = 5 * time.Second, 5 * time.Minute
)

// saved is everything of one person that is on the disk. It is locked: it opens their account, and tells what they watch.
type saved struct {
	account.Kept
	Queue   []watch   `json:"queue,omitempty"`
	Current *watch    `json:"current,omitempty"` // What plays. If the app goes away in the middle, it ended here.
	Seen    []watch   `json:"seen,omitempty"`
	Sent    time.Time `json:"sent"`
}

type person struct {
	trakt   *Trakt
	path    string
	lock    locked.Lock
	wake    chan struct{}
	account *account.Account

	mu    sync.Mutex
	saved saved
	next  time.Time // When Trakt takes the next change.
	rest  time.Duration
	last  int // The number of the newest thing in the queue.
	// While Trakt is left alone. Somebody else's account doesn't wait for it.
	nap    context.Context
	wakeUp context.CancelFunc
}

func (t *Trakt) open(path string, lock locked.Lock) *person {
	p := &person{trakt: t, path: path, lock: lock, wake: make(chan struct{}, 1)}
	p.nap, p.wakeUp = context.WithCancel(t.life)
	if closed, err := os.ReadFile(path); err == nil {
		if data, err := lock.Open(closed); err == nil && json.Unmarshal(data, &p.saved) != nil {
			p.saved = saved{}
		}
	}
	p.account = account.New(account.Config{
		Site: t.ask, Kept: &p.saved.Kept, Lock: &p.mu, Save: p.save, Joined: p.joined, Forget: p.forget,
		Life: t.life, Work: &t.work, Now: t.now, Sleep: t.sleep,
	})
	waited := p.saved.Queue
	p.saved.Queue = nil
	for _, w := range waited {
		if w.Action == "stop" {
			w.Unsure = true // It may have left just before the app went away.
			p.add(w)
		}
	}
	if last := p.saved.Current; last != nil {
		p.end(*last)
	}
	return p
}

// joined is called with the lock held.
func (p *person) joined(isSame bool) {
	if !isSame {
		// Somebody else's account gets nothing that was watched before it.
		p.saved = saved{Kept: p.saved.Kept}
	}
	p.startAfresh()
}

// startAfresh is called with the lock held.
func (p *person) startAfresh() {
	p.rest = 0
	p.wakeUp()
	p.nap, p.wakeUp = context.WithCancel(p.trakt.life)
	p.stir()
}

// forget is called with the lock held.
func (p *person) forget() error {
	p.saved = saved{}
	p.startAfresh()
	if err := os.Remove(p.path); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

// save is called with the lock held.
func (p *person) save() error {
	data, err := json.Marshal(p.saved)
	if err != nil {
		return err
	}
	closed, err := p.lock.Close(data)
	if err != nil {
		return err
	}
	return locked.WriteWhole(p.path, closed, true)
}

func (p *person) stir() {
	select {
	case p.wake <- struct{}{}:
	default:
	}
}

type status struct {
	account.Status
	Waiting int        `json:"waiting"` // How many titles have not reached Trakt.
	Sent    *time.Time `json:"sent,omitempty"`
}

func (p *person) status() status {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := status{Status: p.account.Status()}
	for _, w := range p.saved.Queue {
		if w.Action == "stop" {
			s.Waiting++
		}
	}
	if !p.saved.Sent.IsZero() {
		sent := p.saved.Sent
		s.Sent = &sent
	}
	return s
}

// errStranger is a no to the title itself. To ask again changes nothing.
var errStranger = errors.New("Trakt doesn't know the title")

// errOver means that something came after it while it waited for its turn.
var errOver = errors.New("it is not true anymore")

func (p *person) ask(ctx context.Context, turn int, method, path string, question, answer any) error {
	return p.account.Use(turn, func(token string) error { return p.trakt.ask.ask(ctx, method, path, token, question, answer) })
}

// change is a question that changes something. Trakt takes one a second.
func (p *person) change(ctx context.Context, turn int, w watch, path string, question, answer any) error {
	p.mu.Lock()
	wait := p.next.Sub(p.trakt.now())
	p.mu.Unlock()
	if wait > 0 && !p.trakt.sleep(ctx, wait) {
		return ctx.Err()
	}
	if !p.isStillTrue(w) {
		return errOver
	}
	defer func() {
		p.mu.Lock()
		p.next = p.trakt.now().Add(pace)
		p.mu.Unlock()
	}()
	err := p.ask(ctx, turn, http.MethodPost, path, question, answer)
	switch account.StatusOf(err) {
	case http.StatusConflict:
		return nil // It has it already.
	case http.StatusBadRequest, http.StatusNotFound, http.StatusUnprocessableEntity:
		return errStranger
	}
	return err
}

func (p *person) isStillTrue(w watch) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	at := p.placeOf(w)
	return at >= 0 && (w.Action == "stop" || at == len(p.saved.Queue)-1)
}

// placeOf is -1 for something that is not in the queue anymore. It is called with the lock held.
func (p *person) placeOf(w watch) int {
	return slices.IndexFunc(p.saved.Queue, func(one watch) bool { return one.number == w.number })
}

// hear takes what happened in the player. Without a connection it is forgotten at once. An error means that it is only in
// memory: it still goes out, but it would not outlive the app.
func (p *person) hear(w watch) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.saved.Access == "" && !p.saved.Again {
		return nil
	}
	w.At, w.Unsure = p.trakt.now(), false
	if last := p.saved.Current; last != nil && !last.isSame(w) {
		p.end(*last)
	}
	if w.Progress < beginning {
		p.saved.Seen = slices.DeleteFunc(p.saved.Seen, w.isSame)
	}
	switch w.Action {
	case "stop":
		p.end(w)
	default:
		p.saved.Current = &w
		if w.Action != "at" && !p.hasJustSeen(w) {
			p.add(w)
		}
	}
	p.stir()
	return p.save()
}

// add is called with the lock held.
func (p *person) add(w watch) {
	p.last++
	w.number = p.last
	p.saved.Queue = append(p.saved.Queue, w)
	if extra := len(p.saved.Queue) - maxWaiting; extra > 0 {
		p.saved.Queue = slices.Delete(p.saved.Queue, 0, extra)
	}
}

// end puts the end of a title into the queue. It is called with the lock held.
func (p *person) end(w watch) {
	p.saved.Current = nil
	p.saved.Queue = slices.DeleteFunc(p.saved.Queue, func(one watch) bool { return one.Action != "stop" })
	w.Action = "stop"
	if w.Progress < leastProgress || p.hasJustSeen(w) {
		return
	}
	p.add(w)
	if w.isSeen() {
		p.saved.Seen = append(p.saved.Seen, w)
	}
}

func (p *person) hasJustSeen(w watch) bool {
	p.saved.Seen = slices.DeleteFunc(p.saved.Seen, func(old watch) bool { return w.At.Sub(old.At) > onceIn })
	return w.isSeen() && slices.ContainsFunc(p.saved.Seen, w.isSame)
}

// first is what goes to Trakt next. "Is watching" is only true now, and only as long as nothing came after it.
func (p *person) first() (watch, int, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	now, last := p.trakt.now(), len(p.saved.Queue)-1
	at := 0
	p.saved.Queue = slices.DeleteFunc(p.saved.Queue, func(w watch) bool {
		isLast := at == last
		at++
		return w.isTooOld(now) || w.Action != "stop" && (!isLast || now.Sub(w.At) > fresh)
	})
	if p.saved.Access == "" || len(p.saved.Queue) == 0 {
		return watch{}, 0, false
	}
	return p.saved.Queue[0], p.account.Turn(), true
}

// settle notes how it went, and tells how long to leave Trakt alone, and until when that is right.
func (p *person) settle(w watch, turn int, err error) (time.Duration, context.Context) {
	p.mu.Lock()
	defer p.mu.Unlock()
	at := p.placeOf(w)
	if p.account.Turn() != turn || errors.Is(err, account.ErrAgain) {
		return 0, p.nap
	}
	defer func() { _ = p.save() }()
	isOver := err == nil || errors.Is(err, errStranger) || errors.Is(err, errOver)
	if at >= 0 && (isOver || w.Action != "stop") {
		p.saved.Queue = slices.Delete(p.saved.Queue, at, at+1)
	} else if at >= 0 && account.IsAway(err) {
		p.saved.Queue[at].Unsure = true
	}
	if err == nil {
		p.saved.Sent = p.trakt.now()
	}
	if isOver {
		p.rest = 0
		return 0, p.nap
	}
	p.rest = min(max(2*p.rest, firstRest), longestRest)
	var no *account.Refusal
	if errors.As(err, &no) && no.Status < 500 {
		return max(p.rest, no.Wait), p.nap
	}
	return p.rest, p.nap
}

func (p *person) run() {
	for {
		w, turn, isThere := p.first()
		if !isThere {
			select {
			case <-p.wake:
				continue
			case <-p.trakt.life.Done():
				return
			}
		}
		err := p.tell(p.trakt.life, turn, w)
		if p.trakt.life.Err() != nil {
			return // It stays in the queue.
		}
		if rest, nap := p.settle(w, turn, err); rest > 0 && !p.trakt.sleep(nap, rest) && p.trakt.life.Err() != nil {
			return
		}
	}
}
