package trakt

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"
)

// waiting is what is in the queue, in short.
func (a *app) waiting() string {
	p := a.person(somebody)
	p.mu.Lock()
	defer p.mu.Unlock()
	var all []string
	for _, w := range p.saved.Queue {
		all = append(all, w.Action+" "+w.IMDB)
	}
	return strings.Join(all, ", ")
}

func (a *app) becomes(name string) {
	a.t.Helper()
	a.theirs.set(func() { a.theirs.name = name })
	a.send("POST", "/trakt/main/connect", "")
	a.until("it is the account of "+name, func() bool { return a.state(somebody).Name == name })
}

func TestNothingGoesToTheNextAccount(t *testing.T) {
	// The first person's film is on its way when somebody else connects.
	looking, goOn := make(chan struct{}), make(chan struct{})
	find := func(context.Context, string, int, int) int { looking <- struct{}{}; <-goOn; return 0 }
	a := open(t, newTheirs(t), &clock{at: time.Date(2026, 12, 30, 20, 0, 0, 0, time.UTC)}, t.TempDir(), find)
	a.connect(somebody)
	a.watch("stop", 95, episode)
	<-looking
	a.watch("at", 92, film) // This one still plays.
	a.becomes("stranger")
	close(goOn)
	a.watch("start", 0, other)
	a.quiet()
	a.expect(`/scrobble/start … tt0071562`)
	if s := a.state(somebody); s.Waiting != 0 {
		t.Error(s)
	}
}

func TestWaitsUntilItKnowsWhoItIs(t *testing.T) {
	a := newApp(t)
	a.theirs.nobody = 3
	a.connect(somebody)
	if s := a.state(somebody); s.Name != "somebody" {
		t.Error("it doesn't know who it is:", s)
	}
	// Another name is still the same person, and gets what waited.
	a.theirs.set(func() { a.theirs.access, a.theirs.refresh = "gone", "gone" })
	a.watch("stop", 90, film)
	a.until("asks again", func() bool { return a.state(somebody).State == "again" })
	a.person(somebody).mu.Lock()
	a.person(somebody).saved.Who.Name = "an older name"
	a.person(somebody).mu.Unlock()
	a.connect(somebody)
	a.quiet()
	a.expect(`tt0068646`)
}

func TestTheAccountBeforeDoesNotKeepTheNextWaiting(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	resting := make(chan time.Duration, 1)
	a.sleep = func(ctx context.Context, d time.Duration) bool {
		if d == time.Hour {
			resting <- d
			<-ctx.Done()
			return false
		}
		return a.clock.sleep(ctx, d)
	}
	a.theirs.set(func() { a.theirs.answers["/scrobble/stop"], a.theirs.after = []int{429}, "99999999999999999" })
	a.watch("stop", 40, film)
	<-resting
	a.becomes("stranger")
	a.watch("stop", 90, other)
	a.quiet()
	a.expect(`tt0068646`, `tt0071562`)
}

func TestTakesTheSeriesForAnEpisodeThatTheyDoNotKnow(t *testing.T) {
	a := open(t, newTheirs(t), &clock{at: time.Date(2026, 12, 30, 20, 0, 0, 0, time.UTC)}, t.TempDir(), func(context.Context, string, int, int) int { return 63057 })
	a.connect(somebody)
	a.theirs.set(func() { a.theirs.answers["/scrobble/stop"], a.theirs.unknown = []int{503}, []string{"63057"} })
	a.watch("stop", 90, episode)
	a.quiet()
	a.expect(`/scrobble/stop`, `/sync/history {"episodes" … 63057`, `/sync/history {"shows" … tt0944947`)

	// They know neither, and say yes all the same. It is not asked for ever.
	a.theirs.set(func() { a.theirs.answers["/scrobble/stop"], a.theirs.unknown = []int{503}, []string{"63057", "shows"} })
	sent := a.state(somebody).Sent
	a.clock.pass(time.Hour)
	a.watch("stop", 91, strings.Replace(episode, `"number":2`, `"number":3`, 1))
	a.quiet()
	if now := a.state(somebody).Sent; !now.Equal(*sent) {
		t.Error("it says that Trakt has it:", now)
	}
}

func TestKeepsATitleWhenOnlyTheTokensAreRefused(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	a.theirs.set(func() {
		a.theirs.access = "gone"
		a.theirs.answers["/oauth/token"] = []int{http.StatusBadRequest, http.StatusTooManyRequests}
	})
	a.watch("stop", 90, film)
	a.quiet()
	told := a.theirs.told()
	if len(told) != 1 || !strings.Contains(told[0], "tt0068646") {
		t.Error("it was lost:", told)
	}
}

func TestSaysNothingThatIsOver(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	hold, goOn := make(chan struct{}, 9), make(chan struct{})
	a.sleep = func(ctx context.Context, d time.Duration) bool {
		hold <- struct{}{}
		<-goOn
		return a.clock.sleep(ctx, d)
	}
	p := a.person(somebody)
	p.mu.Lock()
	p.next = a.clock.now().Add(pace)
	p.mu.Unlock()
	a.watch("start", 0, film)
	<-hold // It waits for its turn, and the person goes away at once.
	a.watch("stop", 0.5, film)
	close(goOn)
	a.watch("start", 0, other)
	a.quiet()
	a.expect(`tt0071562`)
}

func TestTakesOnlyWhatWasSentOutOfTheQueue(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	p := a.person(somebody)
	p.mu.Lock()
	p.add(watch{Action: "stop", IMDB: "tt1", Progress: 90, At: a.clock.now()})
	p.add(watch{Action: "stop", IMDB: "tt2", Progress: 90, At: a.clock.now()})
	first, turn := p.saved.Queue[0], p.account.Turn()
	// It fell out of the full queue while it was on its way.
	p.saved.Queue = p.saved.Queue[1:]
	p.mu.Unlock()
	p.settle(first, turn, nil)
	if left := a.waiting(); left != "stop tt2" {
		t.Error("left:", left)
	}
}

func TestCountsASecondTimeFromTheStart(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	a.watch("start", 0, film)
	a.watch("stop", 95, film)
	a.quiet()
	a.clock.pass(time.Hour)
	a.watch("start", 96, film) // Only the credits.
	a.watch("stop", 99, film)
	a.quiet()
	before := len(a.theirs.told())
	a.watch("start", 1, film)
	a.watch("stop", 95, film)
	a.quiet()
	told := a.theirs.told()[before:]
	if len(told) == 0 || !strings.Contains(told[len(told)-1], "/scrobble/stop") {
		t.Error("it was seen twice, and they heard of it once:", told)
	}
}

func TestLooksForWhatMayHaveLeftBefore(t *testing.T) {
	folder, s, c := t.TempDir(), newTheirs(t), &clock{at: time.Date(2026, 12, 30, 20, 0, 0, 0, time.UTC)}
	first := open(t, s, c, folder, nil)
	first.connect(somebody)
	p := first.person(somebody)
	first.Close()
	// The app went away before it could note that Trakt has the film.
	p.mu.Lock()
	p.add(watch{Action: "start", Type: "movie", IMDB: "tt0068646", At: c.now()})
	p.add(watch{Action: "stop", Type: "movie", IMDB: "tt0068646", Progress: 90, At: c.now()})
	if err := p.save(); err != nil {
		t.Fatal(err)
	}
	p.mu.Unlock()
	s.set(func() { s.history = `[{"movie":{"ids":{"imdb":"tt0068646"}}}]` })
	second := open(t, s, c, folder, nil)
	second.quiet()
	second.expect()
}

func TestSaysWhenItCannotBeKept(t *testing.T) {
	a := newApp(t)
	a.connect(somebody)
	p := a.person(somebody)
	p.mu.Lock()
	path := p.path
	p.path = t.TempDir() // A folder is no file.
	p.mu.Unlock()
	if code, _ := a.send("POST", "/trakt/main/watch", `{"action":"stop","progress":90,`+film+`}`); code != http.StatusInsufficientStorage {
		t.Error(code)
	}
	a.quiet()
	a.expect(`tt0068646`) // It goes out all the same.
	p.mu.Lock()
	p.path = path
	p.mu.Unlock()
}
