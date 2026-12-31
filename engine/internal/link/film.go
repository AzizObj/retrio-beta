package link

import (
	"cmp"
	"context"
	"errors"
	"math"
	"net/http"
	"net/http/cookiejar"
	"slices"
	"sync"
	"time"
)

const (
	blockSize = 64 << 10
	// One request asks for so much. A longer one holds the line when the viewer jumps, a shorter one wastes the
	// time until the next answer.
	runSize = 8 << 20
	// Reading through a few pictures costs less than opening another connection.
	readThrough = 4 << 20
	// So much lies ready for whoever reads the film from here to its end, and for somebody who reads a part.
	aheadMost = 16 << 20
	aheadPart = 8 << 20
	// What a film may hold in memory. The player keeps 150 MiB in front of the viewer and 50 MiB behind, and whoever
	// hears the sound of that takes it from here: so all of it has to be here still.
	mostBlocks = (224 << 20) / blockSize
	// One part of so many is forgotten at once, and its memory is used for what comes next.
	forgottenPart = 8
	// The end of a film has its index, and the subtitles are found with it.
	tailSize = 256 << 10
	// Whoever reads so close to the end only looks something up there and comes back.
	nearEnd = 16 << 20
	// A request with less left is worth its connection.
	almostDone = 512 << 10
	// A film has so many small parts, each as large as a picture with the sound around it. Whoever only looks takes one
	// of them first, so a picture of a large film doesn't wait for a second turn.
	pictures    = 12 << 10
	largestLook = 5 << 20
	// The start of a film and its index are read by everybody who opens it, so they stay in memory.
	headSize = 1 << 20
	// How long requests go on without a reader. The player closes one part before it opens the next.
	unreadTime = 3 * time.Second
	// Connections for one film, and for one reader of it when a server gives each one only so much.
	mostRuns  = 6
	mostWidth = 4
	// More than one connection for a reader is only tried for so long after the app said that the picture stands
	// still. A player that fills its memory also reads as fast as it can, and that is no reason.
	starveTime = 20 * time.Second
	// And so long no guest asks for anything. The app tells it every five seconds while the picture stands still.
	starveRest = 6 * time.Second

	everything = math.MaxInt64
)

var (
	errClosed  = errors.New("nobody reads this film any more")
	errQuiet   = errors.New("the film is for the player alone now")
	errNotHeld = errors.New("this part of the film is not here now")
)

// film is a file behind a link, and the parts of it that were read last.
type film struct {
	work    *sync.WaitGroup
	address string
	client  *http.Client
	began   time.Time
	ctx     context.Context
	end     context.CancelFunc

	// These two belong to Links.
	users   int
	left    time.Time // When the last of them went.
	leaving *time.Timer
	unread  *time.Timer

	mu   sync.Mutex
	news *sync.Cond // Something came, or ended.
	// Where the link leads to. It isn't known before the first answer and when the last place is gone.
	place string
	// Somebody asks the link where the film is.
	asking bool
	// When the link was asked last, and how often lately.
	asked time.Time
	links int
	// When a question really went out to the link.
	sent time.Time
	// It closes when the pause before the next question is over early.
	hurried chan struct{}
	// A server asked to be left alone until then.
	notBefore time.Time
	// A server refused something, so one connection has to do.
	isNarrow bool
	// The line that everybody but the player stands in, for all films.
	guests *gate
	// The app said then that the picture stands still and waits for the film.
	starved time.Time
	// Not known before the first answer.
	size int64
	kind string
	// Why the film can't be read here.
	failed error
	// How many bytes it may hold, see Links.
	allowed int64
	// The time until a request is answered, once the place is known.
	trip    time.Duration
	most    int // So many connections the server allows.
	got     int64
	speed   float64 // Bytes a second that one connection usually brings. Zero until it is known.
	blocks  map[int64]*block
	spare   [][]byte
	clock   int64
	readers []*reader
	runs    []*run
	// What the servers were asked for this film. The log tells it without an address.
	count counts
}

// counts is how much a film took from its servers.
type counts struct {
	// Requests to the link, to the place it leads to, and those that were refused or needed another try.
	link, place, refused, again int
	// Requests at the same time, now and at most.
	open, mostOpen int
	bytes          int64
	told           counts0
}

// counts0 is what the log was told last.
type counts0 struct{ link, place, refused, again int }

// block is a small part of the film. It fills up from its beginning.
type block struct {
	data   []byte
	filled int
	used   int64
	// The player read it, or it came for the player.
	isPlayers bool
}

func (b *block) isFull() bool { return b.filled == len(b.data) }

// goesOnAt tells whether this place of the film comes next here. Otherwise somebody else fills the block.
func (b *block) goesOnAt(at int64) bool { return int64(b.filled) == at%blockSize }

// reader is somebody who reads from one place on.
type reader struct {
	pos, end int64
	read     int64
	// It only looks at something here and there, and nobody knows how much of it.
	isGlance bool
	// So much it takes first.
	look int64
	// It isn't the player: it hears the sound further on, or takes a picture for the seek bar. It waits for its turn.
	isGuest bool
	// It only takes what is here or comes for somebody else. Nothing is asked for it.
	isHeld bool
	// Everything before this is there.
	ready int64
	// It is waiting for bytes now.
	isWaiting bool
	// The player opened another place after this one. It reads in one place, so this reader is about to close, and
	// nothing is kept coming ahead of it.
	isBehind bool
	// So many requests for what comes next may run at the same time.
	width int
	pace  pace
}

func newFilm(client http.Client, address string, guests *gate) *film {
	// Some links only lead to their film with the cookies that they set on the way.
	client.Jar, _ = cookiejar.New(nil)
	f := &film{work: new(sync.WaitGroup), address: address, client: &client, guests: guests, began: time.Now(), most: mostRuns, trip: usualTrip, blocks: map[int64]*block{}, hurried: make(chan struct{})}
	f.ctx, f.end = context.WithCancel(context.Background())
	f.news = sync.NewCond(&f.mu)
	return f
}

func (f *film) close() {
	if f.leaving != nil {
		f.leaving.Stop()
	}
	f.end()
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.unread != nil {
		f.unread.Stop()
	}
	f.news.Broadcast()
}

// wake lets everybody look again.
func (f *film) wake() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.news.Broadcast()
}

// isLost tells whether another try can bring something else. A link that was no film can be one later.
func (f *film) isLost() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.failed != nil && (!errors.Is(f.failed, errNoFilm) || time.Since(f.began) > noFilmTime)
}

// isSilent tells whether the first answer should be here by now.
func (f *film) isSilent() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.size == 0 && f.failed == nil && time.Since(f.began) >= openingTime
}

// hurry ends the growing pauses between two questions to the link. They are for a player that stays and waits, and
// whoever closed the film and opens it again wants another try. A question that is on its way goes on, and what a server
// asked for still counts.
func (f *film) hurry() {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.place != "" || f.links <= 2 || time.Since(f.sent) < linkRest {
		return
	}
	f.links, f.asked = 1, time.Now()
	close(f.hurried)
	f.hurried = make(chan struct{})
}

func (f *film) join(from, to int64, isGuest bool) (*reader, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.readers) >= mostReaders {
		return nil, errors.New("too many readers")
	}
	// Whoever names an end wants everything up to it.
	r := &reader{pos: from, end: to, isGuest: isGuest, isGlance: isGuest && to == everything, look: f.look(), width: 1}
	f.readers = append(f.readers, r)
	f.keepInside(r)
	f.passes(r)
	f.plan()
	return r, nil
}

// passes notes that the player reads at r now. A player jumps by opening the new place before it closes the old one, and
// what still came ahead of the old place would take the line from the new one just when the viewer waits for it.
func (f *film) passes(r *reader) {
	if !r.goesToTheEnd() {
		return
	}
	for _, one := range f.runs {
		isHere := one.next-one.next%blockSize <= r.pos && r.pos < one.end
		if stop := (one.next/blockSize + 1) * blockSize; one.open && !one.isGuest && !isHere && stop < one.end {
			one.end = stop // It goes on from there if its reader does.
		}
	}
}

// known is the size of the film, or zero before the first answer.
func (f *film) known() int64 {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.size
}

// has tells whether this place of the film is in memory, or comes now. The film is locked.
func (f *film) has(at int64) bool {
	if b := f.blocks[at/blockSize]; b != nil && int(at%blockSize) < b.filled {
		return true
	}
	return f.runAt(at) != nil
}

// joinHeld lets somebody read a part that is here or on its way, and nothing else.
func (f *film) joinHeld(from, to int64) (*reader, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.failed != nil || f.size == 0 || !f.has(from) || len(f.readers) >= mostReaders {
		return nil, errNotHeld
	}
	r := &reader{pos: from, end: min(to, f.size), ready: from, isGuest: true, isHeld: true, width: 1}
	f.readers = append(f.readers, r)
	return r, nil
}

// keepInside ends a reader where the film ends, as soon as that is known.
func (f *film) keepInside(r *reader) {
	if f.size > 0 {
		r.end = min(r.end, f.size)
		r.pos = min(r.pos, r.end)
	}
}

func (f *film) leave(r *reader) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.readers = slices.DeleteFunc(f.readers, func(other *reader) bool { return other == r })
	if !r.isGuest && f.mark() {
		f.plan() // The place that the player kept is where it reads again.
	}
	if r.isGuest {
		// The next guest waits for the place in the line that this one held.
		f.stopUnreadOf(true)
		return
	}
	if slices.ContainsFunc(f.readers, (*reader).goesToTheEnd) {
		// The player reads somewhere else now, so what it left behind only takes the line from it.
		f.stopUnread()
		return
	}
	if f.ctx.Err() != nil {
		return
	}
	if f.unread != nil {
		f.unread.Stop()
	}
	f.unread = time.AfterFunc(unreadTime, func() {
		f.mu.Lock()
		defer f.mu.Unlock()
		f.stopUnread()
	})
}

// open waits for the first answer.
func (f *film) open(ctx context.Context, r *reader) (size int64, kind string, err error) {
	stop := context.AfterFunc(ctx, f.wake)
	defer stop()
	f.mu.Lock()
	defer f.mu.Unlock()
	for f.size == 0 && f.failed == nil {
		inLine := r.isGuest && len(f.runs) == 0
		if inLine && (f.guests.quietFor(time.Now()) > 0 || errors.Is(ctx.Err(), context.DeadlineExceeded)) {
			return 0, "", errQuiet
		}
		if err := f.over(ctx); err != nil {
			return 0, "", err
		}
		if !inLine {
			f.news.Wait()
			continue
		}
		// The turn can come on another film, which doesn't wake us.
		look := time.AfterFunc(guestLook, f.wake)
		f.news.Wait()
		look.Stop()
		if ctx.Err() == nil {
			f.plan()
		}
	}
	return f.size, f.kind, f.failed
}

func (f *film) over(ctx context.Context) error {
	if f.ctx.Err() != nil {
		return errClosed
	}
	return ctx.Err()
}

// move puts a reader where it really begins, once the size is known.
func (f *film) move(r *reader, from, to int64) {
	f.mu.Lock()
	defer f.mu.Unlock()
	r.pos, r.end, r.ready, r.look = from, to, from, f.look()
	if !r.isHeld {
		f.plan()
	}
}

// next is what r reads next, as much of it as there is. It belongs to r until it goes on.
func (f *film) next(ctx context.Context, r *reader) ([]byte, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	defer func() { r.isWaiting = false }()
	for {
		if b := f.blocks[r.pos/blockSize]; b != nil {
			if at := int(r.pos % blockSize); at < b.filled {
				if r.pace.since.IsZero() {
					r.pace.since, r.pace.got = time.Now(), f.got
				}
				f.touch(b, r.isGuest)
				data := b.data[at:b.filled]
				return data[:min(int64(len(data)), r.end-r.pos)], nil
			}
		}
		if f.failed != nil {
			return nil, f.failed
		}
		if err := f.over(ctx); err != nil {
			return nil, err
		}
		if r.isHeld && f.runAt(r.pos) == nil {
			return nil, errNotHeld
		}
		if r.isGuest && f.size != 0 && f.runAt(r.pos) == nil && f.guests.quietFor(time.Now()) > 0 {
			// A server said no, and the guests stay away for a while. This one hears it now and not after its patience.
			return nil, errQuiet
		}
		r.isWaiting = true
		began := time.Now()
		patience := stuckTime
		if r.isGuest && f.runAt(r.pos) == nil {
			patience = guestLook // It waits for its turn.
		}
		look := time.AfterFunc(patience, f.wake)
		f.news.Wait()
		look.Stop()
		now := time.Now()
		if r.isGuest && !r.isHeld && f.runAt(r.pos) == nil {
			f.plan()
		}
		if one := f.runAt(r.pos); one != nil && (!r.isGuest || one.isGuest) && !r.isHeld && one.isStuck(now) {
			one.stop() // A new request goes on where it stopped.
		}
		if r.pace.since.IsZero() {
			continue // Nothing came yet, so there is no speed.
		}
		r.pace.waited += now.Sub(began)
		if !r.isGuest && !f.isNarrow && now.Sub(f.starved) < starveTime && r.widen(now, f.got) {
			f.plan()
		}
	}
}

func (f *film) advance(r *reader, count int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	before := r.pos / blockSize
	r.pos += int64(count)
	r.read += int64(count)
	if !r.isHeld && r.pos/blockSize != before {
		f.plan()
	}
}

// touch notes who used a block last. What the player has stays as long as it would without guests: whoever hears the sound
// of it reads it once more, and would keep it here longer than what comes after it.
func (f *film) touch(b *block, isGuest bool) {
	if isGuest && b.isPlayers {
		return
	}
	b.isPlayers = !isGuest
	f.clock++
	b.used = f.clock
}

// goesToTheEnd tells the player from those who read a part. The player also looks something up near the end.
func (r *reader) goesToTheEnd() bool { return !r.isGuest && r.end-r.pos > nearEnd }

// mark notes which readers the player left behind: it reads in one place, the newest one that it opened. It tells
// whether that changed for a reader.
func (f *film) mark() (changed bool) {
	isPassed := false
	for at := len(f.readers) - 1; at >= 0; at-- {
		r := f.readers[at]
		isBehind := isPassed && !r.isHeld && r.goesToTheEnd()
		if !r.isHeld && r.goesToTheEnd() {
			isPassed = true
		}
		if r.isBehind != isBehind {
			r.isBehind, changed = isBehind, true
		}
	}
	return changed
}

// ahead is how far the film should be there already.
func (r *reader) ahead() int64 {
	switch {
	case r.isGlance && r.read < r.look:
		return blockSize // It may only want the start of the film, which is there already.
	case r.isGlance:
		return r.glance() / 2
	case r.goesToTheEnd() && r.isBehind:
		return blockSize
	case r.goesToTheEnd():
		return min(runSize+r.read, aheadMost)
	}
	return aheadPart
}

// glance is what one request brings for somebody who only looks: a picture, and then as much again as was read already.
// So a picture costs little, and a long look gets faster all the time.
func (r *reader) glance() int64 { return min(max(r.read, r.look), runSize) }

// look is about as much as one picture of the film takes.
func (f *film) look() int64 { return min(max(f.size/pictures, almostDone), largestLook) }

// isGuide tells whether a place is in the start of the film or in its index.
func (f *film) isGuide(at int64) bool { return at < headSize || f.size-at <= nearEnd }

func (r *reader) until() int64 {
	return min(r.end, r.pos+r.ahead())
}

// plan starts the requests for what is read next. The film is locked.
func (f *film) plan() {
	if f.failed != nil || f.ctx.Err() != nil || len(f.readers) == 0 {
		return
	}
	if f.size == 0 {
		// Everybody waits for the first answer, which tells where the film is.
		first := f.readers[0]
		if first.isHeld {
			return
		}
		if at := slices.IndexFunc(f.readers, func(r *reader) bool { return !r.isGuest }); at >= 0 {
			first = f.readers[at] // The player doesn't wait behind a guest.
		}
		if len(f.runs) > 0 {
			if !first.isGuest && f.runs[0].isGuest {
				f.takeOver(f.runs[0])
				f.began = time.Now()
			}
			return
		}
		if !first.isGuest || f.guests.enter(time.Now()) {
			f.began = time.Now() // Waiting for the line doesn't count against the first answer.
			f.start(first, first.pos, everything)
		}
		return
	}
	f.mark()
	// Give a short lookup the connection it just made the player yield.
	if f.most == 1 && len(f.runs) == 0 {
		for _, r := range f.readers {
			if !r.isGuest && !r.goesToTheEnd() {
				f.supply(r)
				if len(f.runs) != 0 {
					return
				}
			}
		}
	}
	// The player comes before those who only read a part, and before a place that it left.
	for _, isPlayer := range []bool{true, false} {
		for _, r := range f.readers {
			if (r.goesToTheEnd() && !r.isBehind) == isPlayer && !r.isHeld {
				f.supply(r)
			}
		}
	}
}

// supply finds the first gaps before a reader.
func (f *film) supply(r *reader) {
	used := 0
	isLate := false
	for at := max(r.pos, r.ready); at < r.until(); {
		one := f.resumed(r, at)
		if one == nil {
			one = f.runAt(at)
			if one != nil {
				if !r.isGuest && one.isGuest {
					f.takeOver(one)
				}
				f.extend(r, one)
			}
		}
		if one != nil {
			if used++; used == 1 {
				isLate = r.isWaiting && one.next-r.pos < almostDone
			}
			if used >= r.width && !one.endsSoon(f.trip) {
				return
			}
			if isLate && used < r.width {
				f.relieve(r, one)
			}
			at = one.end
			continue
		}
		number := at / blockSize
		if b := f.blocks[number]; b != nil && b.isFull() {
			at = (number + 1) * blockSize
			if used == 0 {
				r.ready = at
			}
			continue
		}
		if len(f.runs) >= f.most {
			if !r.isGuest && !r.isBehind {
				f.yield()
			}
			return
		}
		if r.isGuest && (f.place == "" || f.playerWaits() || time.Since(f.starved) < starveRest || !f.guests.enter(time.Now())) {
			f.endRest()
			return // Its turn comes: next looks again.
		}
		at = f.start(r, at, r.end).end
		if used++; used >= r.width {
			return
		}
	}
}

// endRest takes the place in the line from a guest that waits for its reader. The pictures of the seek bar open the next
// place before they close the one before, so the one before would keep the line from them.
func (f *film) endRest() {
	for _, one := range f.runs {
		if one.isGuest && one.open && one.next >= one.end {
			f.shut(one)
		}
	}
}

// opens tells whether r gets one request that goes on with it, like a player has. Somebody who reads a small part gets
// that part, and several connections that share the work get parts too.
func (f *film) opens(r *reader) bool {
	if r.width > 1 || r.end-r.pos <= runSize {
		return false
	}
	// Whoever only looks takes a little first. Most of them are gone after that.
	return !r.isGlance || r.read >= r.look
}

// playerWaits tells whether the player has nothing to show. Then the line is for it alone.
func (f *film) playerWaits() bool {
	return slices.ContainsFunc(f.readers, func(r *reader) bool { return r.isWaiting && r.goesToTheEnd() })
}

// yield ends the open requests where they may go now, because somebody else needs a connection and there is none left.
// The next request of their reader is an open one again.
func (f *film) yield() {
	for _, one := range f.runs {
		if one.isGuest {
			one.stop()
		} else if one.open {
			f.shut(one)
		}
	}
}

// sendGuestsAway gives the whole line to the player. A guest asks for the rest when its turn comes again.
func (f *film) sendGuestsAway() {
	for _, one := range f.runs {
		if one.isGuest {
			one.stop()
		}
	}
}

// takeOver gives the guest's place back now. The request goes on for the player.
func (f *film) takeOver(one *run) {
	one.isGuest = false
	f.guests.leave()
}

// extend lets an open request go on as far as r reads soon.
func (f *film) extend(r *reader, one *run) {
	// A guest doesn't decide how far the request of the player goes, and it takes nothing while the player waits.
	if !one.open || r.isGuest && (!one.isGuest || f.playerWaits()) {
		return
	}
	if r.width > 1 {
		// The extra connection may be refused. Keep this one until the handoff.
		if one.next >= one.end {
			f.shut(one)
		}
		return
	}
	want := min((r.until()+blockSize-1)/blockSize*blockSize, one.stopsAt(f.size))
	end := one.end
	for end < want && f.otherAt(one, end) == nil {
		next := end
		for next-end <= readThrough {
			if b := f.blocks[next/blockSize]; b == nil || !b.isFull() {
				break
			}
			next += blockSize
		}
		if next-end > readThrough || r.isGuest && next > end {
			break
		}
		end = min(max(next, end+blockSize), one.stopsAt(f.size))
	}
	switch {
	case end > one.end:
		if one.isGuest && !r.isGuest {
			f.takeOver(one)
		}
		one.end = end
		f.news.Broadcast()
	case end < want && one.next >= one.end:
		f.shut(one) // It can't go on from here.
	}
}

// shut makes an open request end where it may go now.
func (f *film) shut(one *run) {
	one.open = false
	f.news.Broadcast()
}

// resumed is the open request that has come as far as at and waits there, when it goes on for r now.
func (f *film) resumed(r *reader, at int64) *run {
	for _, one := range f.runs {
		if one.open && one.end == at && one.ctx.Err() == nil {
			if f.extend(r, one); one.end > at {
				return one
			}
		}
	}
	return nil
}

// otherAt is the request that brings this place of the film, when it isn't one.
func (f *film) otherAt(one *run, at int64) *run {
	for _, other := range f.runs {
		if other != one && other.next-other.next%blockSize <= at && at < other.end {
			return other
		}
	}
	return nil
}

// relieve gives the end of a slow connection's part to a new one. A second connection far ahead doesn't help a reader
// that waits here, and connections to the same server are often not equally fast.
func (f *film) relieve(r *reader, one *run) {
	speed := cmp.Or(one.speed, f.speed)
	if speed == 0 || len(f.runs) >= f.most || float64(one.end-one.next) < speed*lateTime.Seconds() {
		return
	}
	from := one.next + int64(speed*(f.trip+keepWork).Seconds())
	from = (from/blockSize + 1) * blockSize
	if to := one.end; to-from >= almostDone {
		one.end = from
		f.start(r, from, to)
	}
}

func (f *film) runAt(at int64) *run {
	for _, one := range f.runs {
		if one.next-one.next%blockSize <= at && at < one.end {
			return one
		}
	}
	return nil
}

// start asks for the film from a gap on, until something that is there or on its way.
func (f *film) start(r *reader, at, to int64) *run {
	number := at / blockSize
	begin := number * blockSize
	size := int64(runSize)
	if r.isGlance {
		size = r.glance()
	}
	if r.width > 1 {
		// Short parts, so that none of them lets the reader wait for long.
		size = max(almostDone, min(int64(f.speed*partTime.Seconds())/blockSize*blockSize, runSize/2))
	}
	if r.isBehind {
		size = blockSize // The player is about to close it.
	}
	// It ends where a block ends, because two requests can't fill the same one.
	end := begin + size/blockSize*blockSize
	if f.size > 0 {
		end = min(end, f.size)
		if to < end {
			end = min((to+blockSize-1)/blockSize*blockSize, end)
		}
	}
	for next := number + 1; next*blockSize < end; next++ {
		if b := f.blocks[next]; b != nil || f.runAt(next*blockSize) != nil {
			end = next * blockSize
		}
	}
	if b := f.blocks[number]; b != nil {
		begin += int64(b.filled)
	}
	one := &run{next: begin, end: end, open: f.opens(r), isGuest: r.isGuest}
	if one.open && r.end != everything && (f.size == 0 || r.end < f.size) {
		// The server is asked for what this reader wants, and not for the rest of the film.
		one.limit = (r.end + blockSize - 1) / blockSize * blockSize
	}
	if !r.isGuest {
		f.guests.count(time.Now())
	}
	one.ctx, one.stop = context.WithCancel(f.ctx)
	f.runs = append(f.runs, one)
	f.work.Go(func() { f.fetch(one) })
	return one
}

// giveWay ends the requests for what nobody reads soon, because the line is for another film now.
func (f *film) giveWay() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.stopUnread()
}

// stopUnread ends the requests for what nobody reads soon. The film is locked.
func (f *film) stopUnread() { f.stopUnreadOf(false) }

// stopUnreadOf does that for the requests of the guests only, or for all of them.
func (f *film) stopUnreadOf(onlyGuests bool) {
	for _, one := range f.runs {
		if onlyGuests && !one.isGuest {
			continue
		}
		isRead := slices.ContainsFunc(f.readers, func(r *reader) bool {
			if r.isHeld {
				return false // It takes what comes, and keeps nothing coming.
			}
			if one.open {
				// It waits where its reader comes next.
				return r.pos <= one.end && one.next <= r.until()+blockSize
			}
			return one.next < max(r.until(), r.pos+runSize) && r.pos < one.end
		})
		if !isRead && (one.open || one.end-one.next > almostDone) {
			one.stop()
		}
	}
}

// room is where the next bytes of a request go, or nothing at its end.
func (f *film) room(one *run, discard *[]byte) []byte {
	f.mu.Lock()
	defer f.mu.Unlock()
	if one.next >= one.end {
		return nil
	}
	number := one.next / blockSize
	b := f.blocks[number]
	if b == nil {
		if len(f.blocks) >= f.holds() {
			f.forget()
		}
		b = &block{data: f.buffer()[:min(blockSize, f.size-number*blockSize)]}
		f.blocks[number] = b
	}
	if one.open && !one.isGuest && b.filled > int(one.next%blockSize) {
		if *discard == nil {
			*discard = make([]byte, blockSize)
		}
		return (*discard)[:b.filled-int(one.next%blockSize)]
	}
	if !b.goesOnAt(one.next) {
		// Somebody else fills this block, so the request is over here.
		one.end, one.open = one.next, false
		return nil
	}
	f.touch(b, one.isGuest)
	return b.data[b.filled:]
}

// took notes what came into the room and tells whether the reader still needs more.
func (f *film) took(one *run, count int) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	number := one.next / blockSize
	b := f.blocks[number]
	if b == nil || b.filled < int(one.next%blockSize) {
		one.end, one.open = one.next, false
		return false
	}
	if count == 0 {
		if b.filled == 0 {
			delete(f.blocks, number)
		}
		return one.next < one.end
	}
	if b.goesOnAt(one.next) {
		b.filled += count
	}
	one.next += int64(count)
	f.got += int64(count)
	f.count.bytes += int64(count)
	if one.arrived(int64(count), time.Now()) {
		f.speed = cmp.Or(f.speed, one.speed)
		f.speed += (one.speed - f.speed) / 4
	}
	if one.next%blockSize == 0 && one.endsSoon(f.trip) {
		f.plan()
	}
	f.news.Broadcast()
	return one.next < one.end
}

func (f *film) buffer() []byte {
	if last := len(f.spare) - 1; last >= 0 {
		data := f.spare[last]
		f.spare = f.spare[:last]
		return data[:blockSize]
	}
	return make([]byte, blockSize)
}

// holds is how many blocks stay in memory.
func (f *film) holds() int {
	return cmp.Or(int(min(f.allowed/blockSize, math.MaxInt)), mostBlocks)
}

// forget makes room. What somebody reads now or soon stays, and what is still coming. What only guests read goes first: the
// player holds the rest too, and its sound is heard from here.
func (f *film) forget() {
	type old struct {
		number, used int64
		isPlayers    bool
	}
	var unused []old
	for number, b := range f.blocks {
		at := number * blockSize
		isRead := slices.ContainsFunc(f.readers, func(r *reader) bool {
			return at+blockSize > r.pos && at < r.until()
		})
		if !isRead && !f.isGuide(at) && f.runAt(at) == nil {
			unused = append(unused, old{number, b.used, b.isPlayers})
		}
	}
	slices.SortFunc(unused, func(a, b old) int {
		if a.isPlayers != b.isPlayers {
			if a.isPlayers {
				return 1
			}
			return -1
		}
		return cmp.Compare(a.used, b.used)
	})
	most := f.holds() / forgottenPart
	for _, one := range unused[:min(len(unused), most)] {
		if len(f.spare) < most {
			f.spare = append(f.spare, f.blocks[one.number].data)
		}
		delete(f.blocks, one.number)
		// A reader that had this before it, when it looked further ahead, has to ask for it again.
		at := one.number * blockSize
		for _, r := range f.readers {
			if at+blockSize > r.pos && at < r.ready {
				r.ready = at
			}
		}
	}
}

// isAlone tells whether the player has no other request open. A refusal then is about more than their number.
func (f *film) isAlone(one *run) bool {
	return !slices.ContainsFunc(f.runs, func(other *run) bool {
		return other != one && !other.isGuest && other.ctx.Err() == nil
	})
}

// fail ends the film for everybody. The film is locked.
func (f *film) fail(err error) {
	if f.failed == nil {
		f.failed = err
		f.end()
		f.news.Broadcast()
	}
}
