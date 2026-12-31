// Package account connects a person with their account at a website without a password or a key: they type a short code
// there, and the app gets tokens. The tokens stay in the engine. The page of the app never sees them.
package account

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"sync"
	"time"
)

const (
	// Tokens are changed a day before they end, so a computer without internet for a day loses nothing.
	early = 24 * time.Hour
	// Longest that a code waits for the person.
	longestCode = time.Hour
	// What the wait between two questions grows by when a site says that it is asked too often.
	slower = 5 * time.Second
	// Tokens live for weeks. Anything longer is asked for again then.
	longestLife = 365 * 24 * time.Hour
	// New tokens that are on their way when the app closes get this long to arrive: the old ones may be dead already.
	lastWords = 3 * time.Second
)

var (
	// ErrAgain means that the person has to connect again: the site doesn't take what we have.
	ErrAgain = errors.New("not connected")
	// ErrNotYet is the answer of a site while it waits for the person.
	ErrNotYet = errors.New("the code was not typed yet")
	// ErrSlower is ErrNotYet from a site that is asked too often.
	ErrSlower = errors.New("asked too often")
	// ErrNonsense is an answer that lacks what it is for.
	ErrNonsense = errors.New("the answer makes no sense")
)

// Code is what the person types at the site, and Device is what the app asks with in the meantime.
type Code struct {
	Device, Shown, URL string
	Life, Every        time.Duration
}

// Tokens is the answer that every site gives in the same words.
type Tokens struct {
	Access  string `json:"access_token"`
	Refresh string `json:"refresh_token"`
	Expires int64  `json:"expires_in"`
}

func (t Tokens) areWhole() bool { return t.Access != "" && t.Refresh != "" && t.Expires > 0 }

// Site is where the account is.
type Site interface {
	Code(context.Context) (Code, error)
	// Tokens gives ErrNotYet or ErrSlower to be asked again. Everything else is a no.
	Tokens(ctx context.Context, device string) (Tokens, error)
	// Renew has an error that is ErrDead if the site will never take this token again.
	Renew(ctx context.Context, refresh string) (Tokens, error)
	Revoke(ctx context.Context, access string) error
	// Who is asked before an account counts as connected, and again until it is known.
	Who(ctx context.Context, access string) (Who, error)
	// HasPage tells if an address belongs to the site. The app opens it for the person.
	HasPage(address string) bool
}

// Who has the account. The name is only for the settings to show, and people change it.
type Who struct {
	ID   string `json:"id,omitempty"`
	Name string `json:"name,omitempty"`
}

// isSame doesn't take two that nobody knows for the same.
func (w Who) isSame(other Who) bool { return w.ID != "" && w.ID == other.ID }

// Kept is the part that is on the disk. It opens the account, so it has to be locked there.
type Kept struct {
	Access  string    `json:"access,omitempty"`
	Refresh string    `json:"refresh,omitempty"`
	Expires time.Time `json:"expires"`
	Again   bool      `json:"again,omitempty"`
	Who     Who       `json:"who"`
}

// Config says where an account lives. Whoever has it keeps it together with things of their own, so the lock and the file
// are theirs. Save, Joined and Forget are called with the lock held.
type Config struct {
	Site   Site
	Kept   *Kept
	Lock   sync.Locker
	Save   func() error
	Joined func(isSame bool) // Connected, and maybe with another account than before.
	Forget func() error      // Deletes what is on the disk.

	Life  context.Context
	Work  *sync.WaitGroup
	Now   func() time.Time
	Sleep func(context.Context, time.Duration) bool // It is false if there is no time left.
}

type Account struct {
	Config

	signing sync.Mutex // A token for new tokens works once, so there is only one question at a time.
	waiting *asked
	tries   int  // How often somebody asked for a code or said goodbye. An answer to an older try comes too late.
	turn    int  // Another one after every connection and every goodbye. Late answers belong to the one before.
	unsaved bool // The disk doesn't have the newest tokens.
}

// asked is a code that waits for the person.
type asked struct {
	code  Code
	until time.Time
	stop  context.CancelFunc
}

func New(config Config) *Account { return &Account{Config: config} }

// Status is what the page may know.
type Status struct {
	State string     `json:"state"` // off, waiting, on, or again: it was on, and the site says no now.
	Name  string     `json:"name,omitempty"`
	Code  string     `json:"code,omitempty"`
	URL   string     `json:"url,omitempty"`
	Until *time.Time `json:"until,omitempty"`
}

// Status is called with the lock held.
func (a *Account) Status() Status {
	s := Status{State: "off", Name: a.Kept.Who.Name}
	switch {
	case a.waiting != nil:
		until := a.waiting.until
		s.State, s.Code, s.URL, s.Until = "waiting", a.waiting.code.Shown, a.waiting.code.URL, &until
	case a.Kept.Access != "":
		s.State = "on"
	case a.Kept.Again:
		s.State = "again"
	}
	return s
}

// Turn is called with the lock held. It is another number once the account is not the same connection anymore.
func (a *Account) Turn() int { return a.turn }

// Connect asks for a code, and then waits until the person has typed it at the site.
func (a *Account) Connect(ctx context.Context) error {
	a.Lock.Lock()
	a.stopWaiting()
	try := a.tries
	a.Lock.Unlock()
	code, err := a.Site.Code(ctx)
	if err != nil {
		return err
	}
	if code.Device == "" || code.Shown == "" || code.Life <= 0 || !a.Site.HasPage(code.URL) {
		return ErrNonsense
	}
	life := min(code.Life, longestCode)
	a.Lock.Lock()
	defer a.Lock.Unlock()
	if a.tries != try {
		return nil
	}
	wait, stop := context.WithTimeout(a.Life, life)
	now := &asked{code, a.Now().Add(life), stop}
	a.waiting = now
	a.Work.Go(func() {
		defer stop()
		a.wait(wait, now)
	})
	return nil
}

// stopWaiting is called with the lock held.
func (a *Account) stopWaiting() {
	a.tries++
	if a.waiting != nil {
		a.waiting.stop()
		a.waiting = nil
	}
}

func (a *Account) wait(ctx context.Context, now *asked) {
	defer func() {
		a.Lock.Lock()
		if a.waiting == now {
			a.waiting = nil
		}
		a.Lock.Unlock()
	}()
	every := max(now.code.Every, time.Second)
	for a.Sleep(ctx, every) {
		got, err := a.Site.Tokens(ctx, now.code.Device)
		switch {
		case err == nil && got.areWhole():
			if who, isKnown := a.meet(ctx, got.Access, every); isKnown {
				a.welcome(now, got, who)
			}
			return
		case errors.Is(err, ErrSlower):
			every += slower
		case errors.Is(err, ErrNotYet):
		default:
			return // They said no, or the code is too old.
		}
	}
}

// meet asks who it is until the site tells. Without that, what waits for one person could go to another.
func (a *Account) meet(ctx context.Context, access string, every time.Duration) (Who, bool) {
	for {
		if who, err := a.Site.Who(ctx, access); err == nil {
			return who, true
		}
		if !a.Sleep(ctx, every) {
			return Who{}, false
		}
	}
}

func (a *Account) welcome(now *asked, got Tokens, who Who) {
	a.signing.Lock()
	defer a.signing.Unlock()
	a.Lock.Lock()
	defer a.Lock.Unlock()
	if a.waiting != now {
		return
	}
	a.turn++
	isSame := a.Kept.Who.isSame(who)
	a.Kept.Who, a.Kept.Again = who, false
	a.take(got)
	a.Joined(isSame)
	a.save()
}

// save is called with the lock held. What doesn't get to the disk is tried again before the tokens are used.
func (a *Account) save() {
	a.unsaved = a.Save() != nil
	if a.unsaved {
		slog.Warn("the connection with an account can't be saved")
	}
}

func (a *Account) take(got Tokens) {
	a.Kept.Access, a.Kept.Refresh = got.Access, got.Refresh
	a.Kept.Expires = a.Now().Add(Seconds(got.Expires, longestLife))
}

// Leave forgets everything here, also if the site can't be told.
func (a *Account) Leave() error {
	a.signing.Lock()
	defer a.signing.Unlock()
	a.Lock.Lock()
	defer a.Lock.Unlock()
	a.stopWaiting()
	old := a.Kept.Access
	a.turn++
	a.unsaved = false
	*a.Kept = Kept{}
	if old != "" {
		a.Work.Go(func() {
			ctx, cancel := context.WithTimeout(a.Life, patience)
			defer cancel()
			_ = a.Site.Revoke(ctx, old)
		})
	}
	return a.Forget()
}

// Use asks the site something with a token, and once more with a new one if the site refused the first. What belongs to one
// connection, as Turn tells it, never goes out with the tokens of another.
func (a *Account) Use(turn int, ask func(token string) error) error {
	token, err := a.token(turn, "")
	if err != nil {
		return err
	}
	if err = ask(token); !errors.Is(err, ErrRefused) {
		return err
	}
	if token, err = a.token(turn, token); err != nil {
		return err
	}
	return ask(token)
}

// token gives one that the site takes. If it has just refused one, that one is not given again.
func (a *Account) token(turn int, refused string) (string, error) {
	a.signing.Lock()
	defer a.signing.Unlock()
	a.Lock.Lock()
	have, isOurs := *a.Kept, a.turn == turn
	if isOurs && a.unsaved {
		a.save()
	}
	a.Lock.Unlock()
	if !isOurs || have.Access == "" {
		return "", ErrAgain
	}
	left := have.Expires.Sub(a.Now())
	if have.Access != refused && left > early {
		return have.Access, nil
	}
	got, err := a.renew(have.Refresh)
	if err == nil && !got.areWhole() {
		err = ErrNonsense
	}
	a.Lock.Lock()
	defer a.Lock.Unlock()
	if errors.Is(err, ErrDead) {
		a.Kept.Access, a.Kept.Refresh, a.Kept.Again = "", "", true
		a.save()
		return "", ErrAgain
	}
	if err != nil {
		if have.Access != refused && left > 0 {
			return have.Access, nil
		}
		return "", noTokens(err)
	}
	// The old ones are dead now, so these go to the disk before anything else.
	a.take(got)
	a.save()
	return got.Access, nil
}

// renew doesn't stop when whoever asked goes away: the site ends the old tokens before the new ones are here.
func (a *Account) renew(refresh string) (Tokens, error) {
	ctx, cancel := context.WithTimeout(context.Background(), patience)
	defer cancel()
	defer context.AfterFunc(a.Life, func() {
		if a.Sleep(ctx, lastWords) {
			cancel()
		}
	})()
	return a.Site.Renew(ctx, refresh)
}

// noTokens keeps a no to the tokens apart from a no to what was asked with them.
func noTokens(err error) error {
	var no *Refusal
	if errors.As(err, &no) {
		return &Refusal{Status: http.StatusServiceUnavailable, Wait: no.Wait}
	}
	return err
}
