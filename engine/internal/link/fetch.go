package link

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/netguard"
)

const (
	usualTrip = 150 * time.Millisecond
	// A link can take long to lead to its film, because its server may have to get it first. The server that has the
	// film doesn't.
	linkTime  = openTime
	placeTime = 10 * time.Second
	// A server that isn't there, or too busy, gets so long to change its mind before the first answer.
	refusedTime = 5 * time.Second
	// Whoever comes back to a link that is silent for so long wants another try.
	openingTime = 10 * time.Second
	// After this the link of something that was no film is asked again, when somebody opens it.
	noFilmTime = 30 * time.Second
	// How often a request is sent when no answer comes, and after how long the second time: see reach.
	placeTries    = 3
	linkTries     = 2
	linkPatience  = 12 * time.Second
	placePatience = 2 * time.Second
	// A connection that brings nothing for so long is given up.
	silentTime = 8 * time.Second
	// No film is this small, but playlists and messages are. And none is this big.
	leastSize = 1 << 20
	mostSize  = 1 << 44
	// A server that says no so often means it.
	mostRefusals = 3
	longestPause = 4 * time.Second
	// A server that says "not now" is asked again after pauses that grow up to this, and after the time it names
	// itself, as far as that is believable.
	busyPause   = 30 * time.Second
	longestWait = time.Minute
	// So many tries in a row, about two minutes, and the film counts as gone.
	busyTries = 8
	// After so many tries in a row that brought nothing, the link is asked for another place.
	forgetAfter = 3
	// The link counts as left alone after so long.
	linkCalm = 5 * time.Minute
	// Somebody who opens the film again and again asks the link no more often than this.
	linkRest = 5 * time.Second
	// How long it takes to see whether one more connection helps, how much it has to bring, and when to try again.
	paceTime  = 4 * time.Second
	worthIt   = 1.2
	paceAgain = time.Minute
	// At the start and after a jump the picture stands still, so the first try comes as soon as the reader waited so long.
	hungryTime = 1200 * time.Millisecond
	// The speed of a connection is measured over so long.
	speedTime = 250 * time.Millisecond
	// A connection in front of a waiting reader that needs longer for its part gives most of it away, and keeps what it
	// brings until the new one is there and has something ready.
	lateTime = 3 * time.Second
	keepWork = time.Second
	// One that brings nothing for so long, while the reader waits, is replaced.
	stuckTime = 2500 * time.Millisecond
	// When a reader needs several connections, each one takes work for so long.
	partTime = 2500 * time.Millisecond
	// A service that is busy can send a few words before it sends the film. So the link is asked this often again, with
	// growing pauses: three seconds in all. A page is more often all there is, and the viewer waits less for it.
	earlyTries = 4
	pageTries  = 2
	earlyPause = 300 * time.Millisecond
	// Not every server says how long its answer is. This much of it is read to see whether it is only a few words, and
	// nobody waits longer for them.
	mostWords     = 64 << 10
	wordsPatience = 500 * time.Millisecond
	// A request whose reader stands still for so long gives its connection back. A viewer who paused holds none.
	restTime = 30 * time.Second
)

var (
	// The player gets further with these itself.
	errNoFilm = errors.New("not a film that comes in parts")
	// The parts would not belong together.
	errOther = errors.New("the link leads to another film now")
	// Not for good: the film was there, and it will be again.
	errNotice = errors.New("the server sent a message instead of the film")
	errSilent = errors.New("the server says nothing")
	errEarly  = errors.New("the server sent a few words before the film")
	errPage   = errors.New("the server sent a page before the film")
)

// refusal is an answer that is none.
type refusal int

func (r refusal) Error() string { return fmt.Sprintf("the server answered %d", int(r)) }

// isFinal tells whether asking again is pointless.
func (r refusal) isFinal() bool { return r >= 400 && r < 500 && r != 408 && r != 425 && r != 429 }

// isDead tells a server that isn't there or isn't well. With any other mistake the player may still get on by itself: it
// takes certificates that are too old, for example.
func isDead(err error) bool {
	var no refusal
	var way *net.OpError
	return errors.Is(err, errSilent) || errors.Is(err, context.DeadlineExceeded) ||
		errors.As(err, &no) && !no.isFinal() ||
		errors.As(err, &way) && way.Op == "dial" && !errors.Is(err, errNoFilm)
}

// run is a request for a part of the film, and the ones that go on with it when it breaks.
type run struct {
	ctx  context.Context
	stop context.CancelFunc
	// The next byte that comes, and the first one that somebody else brings.
	next, end int64
	// The server was asked for everything from here on, like a player asks. Then end is only how far the request may
	// go now, and it grows as its reader goes on. So a film that plays is one request, and the server waits when the
	// player does.
	open bool
	// Where the request ends for the server, when that is before the end of the film.
	limit int64
	// The first byte beyond this answer. Some servers give less than was asked for.
	answerEnd int64
	// The place that was asked last. Empty for the link.
	place string
	// It is for somebody who isn't the player, and holds the place of the guests in their line.
	isGuest bool
	// Bytes a second lately. Zero until it is known.
	speed float64
	// The measurement that goes on: when it began, and what came since.
	since time.Time
	got   int64
	last  time.Time // Something came then.
}

// arrived takes note of what came. It tells whether the speed is a new one.
// stopsAt is where the request ends at the latest, in a film of this size.
func (one *run) stopsAt(size int64) int64 {
	if one.limit > 0 && (size == 0 || one.limit < size) {
		return one.limit
	}
	return size
}

func (one *run) arrived(count int64, now time.Time) bool {
	one.got += count
	one.last = now
	took := now.Sub(one.since)
	if took < speedTime {
		return false
	}
	speed := float64(one.got) / took.Seconds()
	if one.speed > 0 {
		speed = (one.speed + speed) / 2
	}
	one.speed, one.since, one.got = speed, now, 0
	return true
}

// isStuck tells whether a connection that brought something has stopped.
func (one *run) isStuck(now time.Time) bool {
	return !one.last.IsZero() && now.Sub(one.last) >= stuckTime
}

// endsSoon tells whether it is time to ask for what follows, so that it comes without a break.
func (one *run) endsSoon(trip time.Duration) bool {
	left := one.end - one.next
	return left <= blockSize || float64(left) < one.speed*trip.Seconds()*1.5
}

// pace finds out how many connections are worth it.
type pace struct {
	since  time.Time
	waited time.Duration
	got    int64   // What had come for the film by then.
	before float64 // The speed with one connection less, while the last one is on trial.
	rests  time.Time
}

// widen tries one more connection when the reader waits although data comes all the time. Some servers give each
// connection only so much, and distance slows down each one alone.
func (r *reader) widen(now time.Time, got int64) bool {
	p := &r.pace
	took := now.Sub(p.since)
	if p.since.IsZero() || took < paceTime && (r.width > 1 || p.waited < hungryTime) {
		return false
	}
	speed := float64(got-p.got) / took.Seconds()
	isHungry := p.waited > took/2
	p.since, p.waited, p.got = now, 0, got
	switch {
	case p.before > 0 && speed < p.before*worthIt:
		r.width, p.before, p.rests = r.width-1, 0, now.Add(paceAgain)
	case isHungry && r.width < mostWidth && now.After(p.rests):
		r.width, p.before = r.width+1, speed
		return true
	default:
		p.before = 0
	}
	return false
}

// fetch brings a part of the film, whatever happens to its connection.
func (f *film) fetch(one *run) {
	defer one.stop()
	first := one.next
	var err error
	fails, refusals := 0, 0
	pause := time.Duration(0)
	for {
		before := one.next
		err = f.ask(one)
		if one.next-before >= blockSize {
			fails, refusals, pause = 0, 0, 0
		}
		if err == nil || one.ctx.Err() != nil {
			break
		}
		fails++
		goesOn := false
		if pause, goesOn = f.goesOn(one, err, fails, pause, &refusals); !goesOn {
			break
		}
		select {
		case <-time.After(pause):
		case <-one.ctx.Done():
		}
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if one.isGuest {
		if err == nil && one.ctx.Err() == nil && one.next > first {
			f.guests.worked()
		}
		f.guests.leave()
	}
	f.runs = slices.DeleteFunc(f.runs, func(other *run) bool { return other == one })
	f.plan()
	f.news.Broadcast()
}

// goesOn decides what an error means for the film, and whether the same request is worth another try after a pause.
func (f *film) goesOn(one *run, err error, fails int, pause time.Duration, refusals *int) (time.Duration, bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	var no refusal
	isFinal := errors.Is(err, errNoFilm) || errors.As(err, &no) && no.isFinal()
	isEarly := errors.Is(err, errEarly) || errors.Is(err, errPage)
	isBusy := errors.Is(err, errNotice) || isEarly || no != 0 && !isFinal
	if isBusy || isFinal {
		f.count.refused++
	} else {
		f.count.again++
	}
	why := err
	var requestErr *url.Error
	if errors.As(err, &requestErr) {
		why = requestErr.Err // The URL can contain keys.
	}
	slog.Warn("link: a request failed", "why", why.Error(), "known", f.place != "", "megabyte", f.count.bytes>>20,
		"asked", f.count.place, "links", f.count.link, "refused", f.count.refused, "open", f.count.open)
	// The first time it is tried again at once: connections break.
	soon := time.Duration(0)
	if fails > 1 {
		soon = min(max(2*pause, 100*time.Millisecond), longestPause)
	}
	// A guest gives way to a refused player. Only the other player requests count towards the limit.
	players := 0
	if !one.isGuest && (isBusy || isFinal) {
		for _, other := range f.runs {
			if other.isGuest {
				other.stop()
			} else if other.ctx.Err() == nil {
				players++
			}
		}
	}
	switch {
	case one.isGuest && f.size != 0:
		// A guest never ends the film, and it doesn't go back to the link. A connection that broke is tried again, but
		// not for long. After anything a server said, or its silence, the guest leaves and the others stay away for a
		// while.
		if !isBusy && !isFinal && !errors.Is(err, errOther) && !errors.Is(err, errSilent) {
			return soon, fails <= 2
		}
		f.guests.refused(time.Now())
		return 0, false
	case errors.Is(err, errOther), errors.Is(err, errNoFilm) && f.size == 0:
		f.fail(err)
		return 0, false
	case isEarly:
		if fails > earlyTries || fails > pageTries && errors.Is(err, errPage) {
			f.fail(errNoFilm)
			return 0, false
		}
		return time.Duration(fails) * earlyPause, true
	case !isFinal && f.size == 0:
		if isDead(err) && time.Since(f.began) < refusedTime {
			if wait := time.Until(f.notBefore); isBusy && wait > soon {
				// The server said when it has time. Asking before that only makes it say so for longer, and a wait that
				// is longer than the viewer's is no use.
				if soon = wait; time.Since(f.began)+soon >= refusedTime {
					f.fail(err)
					return 0, false
				}
			}
			return soon, true
		}
		f.fail(err)
		return 0, false
	case isBusy:
		// The server is there and says: not now. More requests, more connections or a new way through the link would
		// only make it say so for longer.
		f.narrow()
		if players > 1 {
			// It doesn't like so many connections. The others go on, and this part comes after them.
			f.most = players - 1
			return 0, false
		}
		f.guests.refused(time.Now())
		if fails > busyTries {
			// The viewer has waited for minutes. Whoever comes back starts from the link again.
			f.fail(err)
			return 0, false
		}
		if fails%forgetAfter == 0 {
			f.place = ""
		}
		later := min(max(2*pause, time.Second), busyPause)
		return max(later, time.Until(f.notBefore)), true
	case !isFinal:
		if errors.Is(err, errSilent) {
			// A server that had the film and says nothing now has had enough, more often than not.
			f.guests.refused(time.Now())
			// It was asked several times, on new connections. The link may know a server that is well.
			f.leavePlace(one)
		}
		if fails%forgetAfter == 0 {
			// It can be the server, and not only the network.
			f.place = ""
		}
		return soon, true
	}
	if f.place != "" {
		// Most places are only good for some hours. The link knows the new one.
		f.place = ""
		return 0, true
	}
	if players > 1 {
		// It doesn't like so many connections. The others go on, and this part comes after them.
		f.most = players - 1
		return 0, false
	}
	*refusals++
	if f.size == 0 || *refusals >= mostRefusals {
		f.fail(err)
		return 0, false
	}
	return soon, true
}

// leavePlace forgets the place that this request asked, unless another request found a new one since.
func (f *film) leavePlace(one *run) {
	if f.place == one.place {
		f.place = ""
	}
}

// narrow ends the search for more connections, for good. A server that refused once is not asked for more.
func (f *film) narrow() {
	f.isNarrow = true
	for _, r := range f.readers {
		r.width = 1
	}
}

// linkWait is how long to wait before the link is asked. The first two times it is asked at once: the place of a
// file can be gone after a long pause. Then the pauses grow, because behind a link is often a service that counts every
// request and answers none for a while when there are too many.
func (f *film) linkWait(now time.Time) time.Duration {
	if now.Sub(f.asked) > linkCalm {
		f.links = 0
	}
	f.links++
	gap := time.Duration(0)
	switch {
	case f.links <= 2:
	case f.links == 3:
		gap = 5 * time.Second
	case f.links == 4:
		gap = 15 * time.Second
	default:
		gap = time.Minute
	}
	wait := max(f.asked.Add(gap).Sub(now), 0)
	f.asked = now.Add(wait)
	return wait
}

// neverAsked takes back what linkWait counted for a question that was given up before it was sent. Otherwise every jump
// during a pause makes the next pause longer, and the viewer waits for minutes while nobody asks anything.
func (f *film) neverAsked(links int, asked time.Time, hurried <-chan struct{}) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.count.link--
	if f.hurried == hurried {
		f.links, f.asked = links, asked
	}
}

// pause waits before a request, and less when somebody hurries. What a server asked for is waited for in any case.
func (f *film) pause(ctx context.Context, wait time.Duration, hurried <-chan struct{}) error {
	for wait > 0 {
		select {
		case <-time.After(wait):
			return nil
		case <-ctx.Done():
			return ctx.Err()
		case <-hurried:
			hurried = nil
			f.mu.Lock()
			wait = min(wait, time.Until(f.notBefore))
			f.mu.Unlock()
		}
	}
	return nil
}

// ask sends one request and takes what comes.
func (f *film) ask(one *run) error {
	wake := context.AfterFunc(one.ctx, f.wake)
	defer wake()
	f.mu.Lock()
	// Only one asks the link, and the others take the place that it finds.
	if one.isGuest && f.size != 0 && f.place == "" {
		f.mu.Unlock()
		return nil
	}
	for f.place == "" && f.asking && one.ctx.Err() == nil {
		f.news.Wait()
	}
	if one.ctx.Err() != nil || one.next >= one.end {
		f.mu.Unlock()
		return one.ctx.Err()
	}
	address, next, end, open, limit := f.place, one.next, one.end, one.open, one.limit
	one.place = address
	one.last = time.Time{} // It isn't stuck, it asks.
	most := placeTime
	isLink := address == ""
	wait := time.Duration(0)
	links, asked := f.links, f.asked
	if isLink {
		address, most = f.address, linkTime
		f.asking = true
		if f.size != 0 {
			// Before the first answer the viewer waits for the film to open, and that is over after a few seconds.
			wait = f.linkWait(time.Now())
		}
		f.count.link++
	} else {
		f.count.place++
	}
	if f.size != 0 {
		// A replacement request owes the server the same wait.
		wait = max(wait, time.Until(f.notBefore))
	}
	hurried := f.hurried
	f.count.open++
	f.count.mostOpen = max(f.count.mostOpen, f.count.open)
	f.mu.Unlock()
	settled := !isLink
	settle := func() {
		if !settled {
			settled = true
			f.mu.Lock()
			f.asking = false
			f.news.Broadcast()
			f.mu.Unlock()
		}
	}
	defer settle()
	defer func() {
		f.mu.Lock()
		f.count.open--
		f.mu.Unlock()
	}()
	if err := f.pause(one.ctx, wait, hurried); err != nil {
		if isLink {
			f.neverAsked(links, asked, hurried)
		}
		return err
	}
	if isLink {
		f.mu.Lock()
		f.sent = time.Now()
		f.mu.Unlock()
	}

	ctx, cancel := context.WithCancelCause(one.ctx)
	defer cancel(nil)
	silence := time.AfterFunc(most, func() { cancel(errSilent) })
	defer silence.Stop()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return errNoFilm
	}
	netguard.Tidy(request.URL)
	// A browser writes spaces like this, so there are links that have them.
	request.URL.RawQuery = strings.ReplaceAll(request.URL.RawQuery, " ", "%20")
	request.Header.Set("User-Agent", userAgent)
	request.Header.Set("Accept", "*/*")
	switch {
	case open && limit > 0:
		request.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", next, limit-1))
	case open:
		request.Header.Set("Range", fmt.Sprintf("bytes=%d-", next))
	default:
		request.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", next, end-1))
	}
	began := time.Now()
	answer, err := f.reach(request, isLink)
	if err == nil {
		defer answer.Body.Close()
	}
	if errors.Is(context.Cause(ctx), errSilent) {
		return errSilent
	}
	if err != nil {
		return err
	}
	trip := time.Since(began)
	f.measure(answer)
	err = f.learn(one, answer, trip)
	settle()
	if err != nil {
		return err
	}
	var discard []byte
	for {
		silence.Reset(silentTime)
		into := f.room(one, &discard)
		if into == nil {
			if !open || !f.rest(one, silence) {
				return nil
			}
			continue
		}
		count, err := answer.Body.Read(into)
		more := f.took(one, count)
		if one.next >= one.answerEnd {
			return nil
		}
		if err != nil && more {
			return errors.Join(io.ErrUnexpectedEOF, err)
		}
		if err != nil {
			return nil
		}
	}
}

// rest lets an open request wait at its end until its reader has gone on. The server waits with it, as it does for a
// player whose memory is full. It tells whether the request goes on.
func (f *film) rest(one *run, silence *time.Timer) bool {
	silence.Stop()
	began := time.Now()
	tired := time.AfterFunc(restTime, f.wake)
	defer tired.Stop()
	f.mu.Lock()
	defer f.mu.Unlock()
	one.last = time.Time{} // It isn't stuck, it rests.
	for one.next >= one.end {
		if !one.open || f.size > 0 && one.end >= one.stopsAt(f.size) || one.ctx.Err() != nil || time.Since(began) >= restTime {
			return false
		}
		if f.otherAt(one, one.end) != nil {
			return false
		}
		f.news.Wait()
	}
	return true
}

// reach sends a request, and once more when no answer comes. Now and then a server takes a request and forgets it, or
// it forgot a connection that rested.
//
// The place of a file is asked again soon and on a new connection, and the request before is given up first: such
// servers count the connections of one viewer. A link gets a second request only after long, and no third one: behind
// it is often a service that counts every request, and it may just take its time.
func (f *film) reach(request *http.Request, isLink bool) (*http.Response, error) {
	type reply struct {
		answer *http.Response
		err    error
		try    int
	}
	patience, most := placePatience, placeTries
	if isLink {
		patience, most = linkPatience, linkTries
	}
	replies := make(chan reply)
	done := make(chan struct{})
	defer close(done)
	stops := make([]context.CancelFunc, 0, most)
	try := func() {
		ctx, stop := context.WithCancel(request.Context())
		stops = append(stops, stop)
		number := len(stops)
		f.work.Go(func() {
			answer, err := f.client.Do(request.Clone(ctx))
			select {
			case replies <- reply{answer, err, number}:
			case <-done:
				if err == nil {
					_ = answer.Body.Close()
				}
			}
		})
	}
	try()
	waiting := 1
	again := time.NewTimer(patience)
	defer again.Stop()
	for {
		select {
		case <-request.Context().Done():
			return nil, request.Context().Err()
		case <-again.C:
			slog.Warn("link: no answer yet, asking once more", "after", patience.Milliseconds(), "try", len(stops)+1, "link", isLink)
			if !isLink {
				stops[len(stops)-1]()
			}
			// The other connections that rest are as old as this one.
			f.client.CloseIdleConnections()
			try()
			waiting++
			if len(stops) < most {
				patience *= 2
				again.Reset(patience)
			}
		case one := <-replies:
			waiting--
			isGivenUp := !isLink && one.try != len(stops)
			// Only the link has two live tries. A cancelled try can't improve an answer.
			if isGivenUp || isLink && waiting > 0 && (one.err != nil || one.answer.StatusCode >= 400) {
				if one.err == nil {
					_ = one.answer.Body.Close()
				}
				continue
			}
			for number, stop := range stops {
				if number+1 != one.try {
					stop()
				}
			}
			return one.answer, one.err
		}
	}
}

// learn takes from an answer what it tells about the film, and makes sure that it is the part that was asked for.
func (f *film) learn(one *run, answer *http.Response, trip time.Duration) error {
	from := domain(answer.Request.URL.Host)
	f.mu.Lock()
	defer f.mu.Unlock()
	// A film that is known, and now something that is none: that is a message, like "too many requests", which some
	// services send as a page or as a short film of its own.
	notFilm := errNoFilm
	if f.size != 0 {
		notFilm = errNotice
	}
	switch answer.StatusCode {
	case http.StatusPartialContent:
	case http.StatusOK:
		slog.Warn("link: no part of the film came", "from", from, "kind", kindOf(answer.Header.Get("Content-Type")),
			"megabyte", answer.ContentLength>>20)
		if f.size == 0 && isFewWords(answer) {
			if strings.Contains(strings.ToLower(answer.Header.Get("Content-Type")), "html") {
				return errPage
			}
			return errEarly
		}
		return notFilm
	case http.StatusRequestedRangeNotSatisfiable:
		// The file there ends before the part that was asked for. Its size tells what it is.
		var size int64
		if _, err := fmt.Sscanf(answer.Header.Get("Content-Range"), "bytes */%d", &size); err != nil || f.size == 0 || size == f.size {
			return refusal(answer.StatusCode)
		}
		slog.Warn("link: another size", "was", f.size, "is", size, "from", from)
		if size < f.size/4 {
			return errNotice
		}
		return errOther
	default:
		slog.Warn("link: refused", "status", answer.StatusCode, "from", from, "limits", limits(answer.Header))
		// With more requests of the player open, the server most likely minds their number, and the one that is left
		// owes it no wait.
		if wait := retryAfter(answer.Header); !one.isGuest && wait > 0 && f.isAlone(one) {
			if until := time.Now().Add(wait); until.After(f.notBefore) {
				f.notBefore = until
			}
		}
		return refusal(answer.StatusCode)
	}
	var first, last, size int64
	if _, err := fmt.Sscanf(answer.Header.Get("Content-Range"), "bytes %d-%d/%d", &first, &last, &size); err != nil {
		return notFilm
	}
	if f.size != 0 && f.size != size {
		slog.Warn("link: another size", "was", f.size, "is", size, "from", from, "kind", kindOf(answer.Header.Get("Content-Type")))
		if size < f.size/4 {
			return errNotice
		}
		return errOther
	}
	if first != one.next || last < first || last >= size || size < leastSize || size > mostSize {
		return notFilm
	}
	place := answer.Request.URL.String()
	if f.place == place {
		f.trip = trip
	}
	f.place = place
	one.answerEnd = last + 1
	one.since, one.got = time.Now(), 0
	if f.size == 0 {
		slog.Warn("link: a film opens", "megabyte", size>>20, "from", from, "through", domain(hostOf(f.address)),
			"took", trip.Milliseconds(), "limits", limits(answer.Header))
		f.size, f.kind = size, kindOf(answer.Header.Get("Content-Type"))
		one.end = min(one.end, size)
		for _, r := range f.readers {
			f.keepInside(r)
		}
		if tail := (size - tailSize) / blockSize * blockSize; !one.isGuest && tail > one.end {
			f.start(&reader{width: 1}, tail, size)
		}
		f.plan()
	}
	f.news.Broadcast()
	return nil
}

// measure finds out how long an answer is that does not say so, when it is only a few words. One that goes on, or that
// takes its time, stays without a length.
func (f *film) measure(answer *http.Response) {
	f.mu.Lock()
	isOpen := f.size != 0
	f.mu.Unlock()
	if isOpen || answer.StatusCode != http.StatusOK || answer.ContentLength >= 0 || isList(answer) {
		return
	}
	type words struct {
		count int64
		err   error
	}
	came := make(chan words, 1)
	f.work.Go(func() {
		// Whoever asked closes the answer, and then this ends too.
		count, err := io.Copy(io.Discard, io.LimitReader(answer.Body, mostWords+1))
		came <- words{count, err}
	})
	select {
	case one := <-came:
		if one.err == nil && one.count <= mostWords {
			answer.ContentLength = one.count
		}
	case <-time.After(wordsPatience):
	case <-answer.Request.Context().Done():
	}
}

// isFewWords tells an answer that is too short for a film. A list of parts is short too, and the player reads that.
func isFewWords(answer *http.Response) bool {
	return !isList(answer) && answer.ContentLength >= 0 && answer.ContentLength < leastSize
}

func isList(answer *http.Response) bool {
	kind := strings.ToLower(answer.Header.Get("Content-Type"))
	name := strings.ToLower(answer.Request.URL.Path) // Not every server names the kind.
	return strings.Contains(kind, "mpegurl") || strings.Contains(kind, "dash+xml") ||
		strings.HasSuffix(name, ".m3u8") || strings.HasSuffix(name, ".mpd")
}

// retryAfter is how long a server asks to be left alone, as far as that is believable.
func retryAfter(header http.Header) time.Duration {
	said := header.Get("Retry-After")
	if seconds, err := strconv.ParseInt(said, 10, 64); err == nil {
		// A number that large would not fit into a time.
		return time.Duration(min(max(seconds, 0), int64(longestWait/time.Second))) * time.Second
	}
	if at, err := http.ParseTime(said); err == nil {
		return min(max(time.Until(at), 0), longestWait)
	}
	return 0
}

// domain is the end of a server's name, which says whose it is. The log gets no more than that.
func domain(host string) string {
	name, _, err := net.SplitHostPort(host)
	if err != nil {
		name = host
	}
	if net.ParseIP(name) != nil {
		return "a number"
	}
	labels := strings.Split(name, ".")
	return strings.Join(labels[max(len(labels)-2, 0):], ".")
}

// hostOf gives nothing of an address that it cannot read: the rest of it can hold somebody's key.
func hostOf(address string) string {
	link, err := url.Parse(address)
	if err != nil {
		return ""
	}
	return link.Hostname()
}

// limits is what a server says about how much it gives, for the log.
func limits(header http.Header) string {
	var said []string
	for name, values := range header {
		lower := strings.ToLower(name)
		if lower == "retry-after" || strings.Contains(lower, "ratelimit") || strings.Contains(lower, "rate-limit") {
			said = append(said, lower+"="+values[0][:min(len(values[0]), 24)])
		}
	}
	slices.Sort(said)
	return strings.Join(said, " ")
}

// kindOf is what a server says about its file, when it can be true.
func kindOf(kind string) string {
	name, _, _ := strings.Cut(kind, ";")
	if strings.HasPrefix(name, "video/") || strings.HasPrefix(name, "audio/") {
		return name
	}
	return "application/octet-stream"
}
