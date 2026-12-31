package torrent

import (
	"cmp"
	"iter"
	"math"
	"slices"
	"time"

	"golang.org/x/time/rate"

	requestStrategy "github.com/anacrolix/torrent/internal/request-strategy"
	"github.com/anacrolix/torrent/metainfo"
	typedRoaring "github.com/anacrolix/torrent/typed-roaring"
)

// Requests for somebody who is watching.
//
// The strategy in requesting.go gives a peer a batch, waits until all of it has arrived and only
// then asks for more, and it leaves all of an urgent piece to the first peer that comes along. A
// download doesn't mind. A viewer waits for one piece at a time, so that piece has to come from all
// peers at once, from each as much as it can deliver in time.
//
// While a Torrent has readers we therefore keep an estimate of the speed and the distance of every
// peer. From that follows when a block would arrive and when its piece could be complete, and:
//   - a block is asked for where it arrives in time; a slow peer works further ahead,
//   - a peer always has a little more to do than it can finish in one round trip,
//   - a block that is late moves to a peer that has it sooner,
//   - what was asked for a place the viewer has left is taken back,
//   - a speed limit holds back what nobody waits for, never the viewer.

const (
	// Work given to a peer beyond a round trip. What a peer has sent can't be taken back, so more
	// makes a jump slower. Less leaves fast peers idle between two updates.
	streamQueueTime = 200 * time.Millisecond
	// What we assume about a peer that hasn't sent anything yet.
	streamFirstRate   = 1 << 19 // bytes a second
	streamFirstTrip   = 250 * time.Millisecond
	streamFirstBlocks = 8
	// The missing pieces in front of a reader in which late blocks change hands: at least so many, and all
	// that the peers can have here in this time.
	streamRescuePieces = 3
	streamRescueTime   = 500 * time.Millisecond
	// How far behind the pieces of a reader peers with nothing better to do go on in order, as the time
	// all peers need for it.
	streamFurther = 20 // seconds
	// How often a reader that waits for a piece looks for late blocks.
	streamHurryInterval = 50 * time.Millisecond
	// The speed of a peer is measured over at least this long.
	streamPaceSample = 100 * time.Millisecond
	// How long a peer may send nothing, besides the round trips, before we doubt its speed.
	streamSilence = 100 * time.Millisecond
	// How much of the speed limit a viewer can use up in advance.
	streamLimitDebt = 10 // seconds
)

// What the blocks we got from a peer say about its speed and distance.
type peerPace struct {
	rate  float64       // Bytes a second while it has work to do. Zero before the first block.
	guess bool          // Only the first block is known, and its time has the distance in it.
	trip  time.Duration // The shortest time from a request to its block. Zero until measured.
	since time.Time     // When the block arrived that began the current measurement.
	bytes int64         // What arrived after that block.
	waits time.Time     // Since when the peer has work to do and sends nothing. Zero without work.
	asked int           // How many blocks we asked for.
	queue []int         // Which of them we still wait for. Peers send them in the order we asked.
	got   int           // Which one came last.
}

// arrived takes note of a block that was asked for at the given time.
func (me *peerPace) arrived(size int64, asked, now time.Time) {
	me.waits = now
	trip := max(now.Sub(asked), time.Millisecond)
	if me.trip == 0 || trip < me.trip {
		me.trip = trip
	}
	if me.rate == 0 {
		me.rate, me.guess = 2*float64(size)/trip.Seconds(), true
	}
	if me.since.IsZero() {
		me.since, me.bytes = now, 0
		return
	}
	me.bytes += size
	if took := now.Sub(me.since); took >= streamPaceSample || me.guess && took >= streamPaceSample/5 {
		me.measure(now)
		me.since, me.bytes = now, 0
	}
}

func (me *peerPace) measure(now time.Time) {
	rate := float64(me.bytes) / now.Sub(me.since).Seconds()
	if me.guess {
		me.rate, me.guess = rate, false
	} else {
		me.rate += (rate - me.rate) * 0.4
	}
}

// idle ends the measurement, because the peer has nothing left to send.
func (me *peerPace) idle() {
	me.since, me.waits, me.queue = time.Time{}, time.Time{}, me.queue[:0]
}

// ask gives the next block its number.
func (me *peerPace) ask() int {
	me.asked++
	me.queue = append(me.queue, me.asked)
	return me.asked
}

func (me *peerPace) forget(nth int) {
	if i, ok := slices.BinarySearch(me.queue, nth); ok {
		me.queue = slices.Delete(me.queue, i, i+1)
	}
}

func (me *peerPace) known() (rate float64, trip time.Duration) {
	return cmp.Or(me.rate, streamFirstRate), cmp.Or(me.trip, streamFirstTrip)
}

// streamPace is what to expect from the peer now. One that has work to do and sends nothing isn't as fast as
// it was.
func (p *PeerConn) streamPace() (rate float64, trip time.Duration) {
	rate, trip = p.pace.known()
	if p.pace.waits.IsZero() {
		return
	}
	if silent := time.Since(p.pace.waits); silent > 2*trip+streamSilence {
		rate = min(rate, float64(p.t.chunkSize)/silent.Seconds())
	}
	return
}

// streamIdle takes note that the peer has no work left. If others got it because nothing came, the peer has
// to show first that it is faster again.
func (p *PeerConn) streamIdle() {
	known, _ := p.pace.known()
	if rate, _ := p.streamPace(); rate < known {
		p.pace.rate, p.pace.guess = rate, true
	}
	p.pace.idle()
}

// streaming reports whether somebody reads the Torrent, so its peers are asked as in this file. Storage
// that only holds a part of the Torrent needs the usual order, which knows how much fits.
func (t *Torrent) streaming() bool {
	return len(t.readers) != 0 && (t.storage == nil || t.storage.Capacity == nil)
}

func (t *Torrent) blockTime(rate float64) time.Duration {
	return max(time.Nanosecond, time.Duration(float64(t.chunkSize)/rate*float64(time.Second)))
}

// streamArrival is how long the nth outstanding block of the peer takes.
func (p *PeerConn) streamArrival(n int) time.Duration {
	rate, trip := p.streamPace()
	return trip + time.Duration(n-1)*p.t.blockTime(rate)
}

// streamTarget is how many blocks the peer should have to do.
func (p *PeerConn) streamTarget() maxRequests {
	n := streamFirstBlocks
	if p.pace.rate != 0 {
		rate, trip := p.streamPace()
		n = 2 + int(min((trip+streamQueueTime)/p.t.blockTime(rate), time.Duration(maxLocalToRemoteRequests)))
	}
	return max(1, min(n, p.PeerMaxRequests, maxLocalToRemoteRequests))
}

// streamSwarm is the speed of all peers that can send now, and their distance weighted by it. Known
// is the part of the speed that was measured.
func (t *Torrent) streamSwarm() (rate, known float64, trip time.Duration) {
	var weighted float64
	for c := range t.conns {
		if c.wireState.PeerChoking() {
			continue
		}
		r, d := c.streamPace()
		known += min(r, c.pace.rate)
		rate += r
		weighted += r * float64(d)
	}
	if rate == 0 {
		return streamFirstRate, 0, streamFirstTrip
	}
	return rate, known, time.Duration(weighted / rate)
}

// streamSoonest is when one more block of the piece could be here.
func (t *Torrent) streamSoonest(piece pieceIndex) (ret time.Duration, measured bool) {
	for c := range t.conns {
		if !c.canRequestPiece(piece) {
			continue
		}
		rate, trip := c.streamPace()
		if c.pace.rate != 0 && rate == c.pace.rate {
			measured = true
		}
		if arrival := trip + time.Duration(c.wireState.NumRequests())*t.blockTime(rate); ret == 0 || arrival < ret {
			ret = arrival
		}
	}
	return
}

// streamReaders returns the pieces every reader wants. The reader that was opened or moved last is
// the one somebody waits for, so it comes first.
func (t *Torrent) streamReaders() (ret []pieceRange) {
	readers := make([]*reader, 0, len(t.readers))
	for r := range t.readers {
		if r.pieces.begin < r.pieces.end {
			readers = append(readers, r)
		}
	}
	slices.SortFunc(readers, func(a, b *reader) int { return b.moved.Compare(a.moved) })
	for _, r := range readers {
		ret = append(ret, r.pieces)
	}
	return
}

// streamPlan collects the blocks to ask one peer for.
type streamPlan struct {
	p          *PeerConn
	t          *Torrent
	now        time.Time
	target     int
	pending    int // Blocks the peer has to do, with the ones collected here.
	steal      bool
	swarmRate  float64
	swarmTrip  time.Duration
	newcomer   bool  // Nothing came from the peer yet, but from others.
	ahead      int64 // Bytes that are missing up to the piece in question.
	asks       []RequestIndex
	seen       map[pieceIndex]struct{}
	interested bool
}

func (me *streamPlan) full() bool {
	return me.pending >= me.target
}

// needed is when the peers can have everything here up to the piece in question.
func (me *streamPlan) needed() time.Duration {
	return time.Duration(float64(me.ahead) / me.swarmRate * float64(time.Second))
}

// Stop walking a large piece as soon as the peer has enough work.
func (t *Torrent) missingBlocks(piece pieceIndex) iter.Seq[RequestIndex] {
	return func(yield func(RequestIndex) bool) {
		begin := t.pieceRequestIndexBegin(piece)
		end := begin + t.pieceNumChunks(piece)
		var dirty typedRoaring.Iterator[RequestIndex]
		dirty.Initialize(&t.dirtyChunks)
		dirty.AdvanceIfNeeded(begin)
		for begin < end {
			next := end
			if dirty.HasNext() {
				next = min(end, dirty.Next())
			}
			for r := begin; r < next; r++ {
				if !yield(r) {
					return
				}
			}
			if next == end {
				return
			}
			begin = next + 1
		}
	}
}

// piece collects the blocks of a piece the peer can deliver in time. With rescue it also takes
// blocks over that are late at another peer.
func (me *streamPlan) piece(piece pieceIndex, rescue bool) {
	t, p := me.t, me.p
	if _, ok := me.seen[piece]; ok {
		return // Two readers are close to each other.
	}
	me.seen[piece] = struct{}{}
	missing := int(t.pieceNumPendingChunks(piece))
	me.ahead += int64(missing) * int64(t.chunkSize)
	if !p.peerHasPiece(piece) {
		return
	}
	if p.wireState.PeerChoking() && !p.wireState.PeerAllowedFast().Contains(piece) {
		me.interested = true
		return
	}
	me.interested = true
	if !rescue && t.pieceRequests[piece] >= missing {
		return
	}
	rate, trip := p.streamPace()
	block := t.blockTime(rate)
	due := me.swarmTrip + me.needed()
	if rescue {
		// All peers can be busy with pieces further ahead. Then the one that is free first takes it.
		soonest, measured := t.streamSoonest(piece)
		if me.newcomer && measured {
			return
		}
		due = max(due, soonest)
	}
	due += min(block, 50*time.Millisecond)
	cancelled := &p.requestIndexes().Cancelled
	for r := range t.missingBlocks(piece) {
		if cancelled.Contains(r) {
			continue
		}
		arrival := trip + time.Duration(me.pending)*block
		if holder := t.requestingPeer(r); holder == p {
			continue
		} else if holder != nil {
			if !rescue || !me.steal || !t.requestLate(r, me.now, max(arrival, me.needed())) {
				continue
			}
		} else if arrival > due {
			// Others have it sooner. They ask for it as soon as they can.
			return
		}
		me.asks = append(me.asks, r)
		me.pending++
		if me.full() {
			return
		}
	}
}

// requestLate reports whether a block that is asked for already would arrive clearly sooner from a
// peer that needs the given time for it.
func (t *Torrent) requestLate(r RequestIndex, now time.Time, arrival time.Duration) bool {
	return arrival+arrival/2+30*time.Millisecond < t.requestLeft(r, now)
}

// requestLeft is how long a block that is asked for already may still take. It goes by what we know about
// its peer now: when we asked, that was often nothing.
func (t *Torrent) requestLeft(r RequestIndex, now time.Time) time.Duration {
	state := t.requestState[r]
	left := state.due.Sub(now)
	holder := state.peer.Value()
	if holder != nil && holder.pace.rate == 0 {
		// Nothing came from the peer yet. A third of them never send anything, so the longer that lasts, the
		// longer it may still take.
		return max(left, 2*now.Sub(state.when))
	}
	if holder != nil && state.nth > holder.pace.got {
		before, _ := slices.BinarySearch(holder.pace.queue, state.nth)
		rate, trip := holder.streamPace()
		return max(trip-now.Sub(state.when), time.Duration(before+1)*t.blockTime(rate))
	}
	// Later ones are here already.
	return max(left, -left)
}

// further goes on behind the pieces of a reader. The usual order would begin somewhere else in the
// file, and the reader would find nothing ready when it gets here.
func (me *streamPlan) further(from pieceIndex) {
	t := me.t
	var pending typedRoaring.Iterator[pieceIndex]
	pending.Initialize(&t._pendingPieces)
	pending.AdvanceIfNeeded(from)
	for pending.HasNext() && !me.full() && float64(me.ahead) < me.swarmRate*streamFurther {
		i := pending.Next()
		if p := t.piece(i); !p.ignoreForRequests() && p.purePriority() != PiecePriorityNone {
			me.piece(i, false)
		}
	}
}

// rest collects blocks of pieces nobody is going to read soon, in the usual order.
func (me *streamPlan) rest() {
	t := me.t
	t.getRequestablePieces(func(ih metainfo.Hash, piece pieceIndex, _ requestStrategy.PieceRequestOrderState) bool {
		if ih != *t.canonicalShortInfohash() || !me.p.peerHasPiece(piece) {
			return true
		}
		if _, ok := me.seen[piece]; ok {
			return true
		}
		if me.p.wireState.PeerChoking() && !me.p.wireState.PeerAllowedFast().Contains(piece) {
			me.interested = true
			return false
		}
		me.interested = true
		if t.pieceRequests[piece] >= int(t.pieceNumPendingChunks(piece)) {
			return true
		}
		cancelled := &me.p.requestIndexes().Cancelled
		for r := range t.missingBlocks(piece) {
			if cancelled.Contains(r) || t.requestingPeer(r) != nil {
				continue
			}
			me.asks = append(me.asks, r)
			me.pending++
			if me.full() {
				return false
			}
		}
		return true
	})
}

// aheadLimit returns the speed limit, or nil if there is none.
func (t *Torrent) aheadLimit() *rate.Limiter {
	limiter := t.cl.config.AheadRateLimiter
	if limiter == nil || limiter.Limit() == rate.Inf {
		return nil
	}
	return limiter
}

// spendAhead counts what arrived, whoever it is for.
func (t *Torrent) spendAhead(n int, now time.Time) {
	limiter := t.aheadLimit()
	if limiter != nil && limiter.TokensAt(now) > -streamLimitDebt*float64(limiter.Limit()) {
		limiter.ReserveN(now, n)
	}
}

// aheadRoom is how many blocks the speed limit leaves for pieces nobody waits for. What is on its way
// counts already.
func (t *Torrent) aheadRoom(now time.Time) int {
	limiter := t.aheadLimit()
	if limiter == nil {
		return math.MaxInt
	}
	return int(limiter.TokensAt(now)/float64(t.chunkSize)) - len(t.requestState)
}

// askLater gives the peers their next work when the speed limit has room again.
func (t *Torrent) askLater(now time.Time) {
	limiter := t.aheadLimit()
	if limiter == nil || t.aheadTimer != nil {
		return
	}
	wait := time.Duration(-limiter.TokensAt(now) / float64(limiter.Limit()) * float64(time.Second))
	wait = max(streamQueueTime, min(wait, time.Second)) // The limit can change meanwhile.
	t.aheadTimer = time.AfterFunc(wait, func() {
		t.lockDomain()
		defer t.unlockDomain()
		t.aheadTimer = nil
		if !t.closed.IsSet() {
			t.onNeedUpdateRequests("speed limit")
		}
	})
}

// streamWake gives the pieces a reader wants from now on to the peers that have little to do. Without a
// speed limit they are busy with those pieces already.
func (t *Torrent) streamWake(from, to pieceRange, jumped bool) {
	if !t.streaming() {
		return
	}
	for i := to.begin; i < to.end; i++ {
		if i >= from.begin && i < from.end || t.piece(i).ignoreForRequests() {
			continue
		}
		for c := range t.conns {
			if !c.isLowOnRequests() {
				continue
			}
			// A jump freed this queue. It can take late blocks at the new position.
			if jumped && c.needRequestUpdate == peerUpdateRequestsPeerCancelReason {
				c.needRequestUpdate = "reader moved"
			} else {
				c.onNeedUpdateRequests("reader moved")
			}
		}
		return
	}
}

// readersWait reports whether something is missing in front of a reader.
func (t *Torrent) readersWait() bool {
	for r := range t.readers {
		for i := r.pieces.begin; i < r.pieces.end; i++ {
			if !t.pieceComplete(i) {
				return true
			}
		}
	}
	return false
}

// ReadersWait reports whether something is missing in front of a Reader, within its readahead.
func (t *Torrent) ReadersWait() bool {
	t.rLockDomain()
	defer t.rUnlockDomain()
	return t.readersWait()
}

// streamRequests gives the peer its next work.
func (p *PeerConn) streamRequests() {
	t := p.t
	if p.closed.IsSet() || !t.haveInfo() || t.closed.IsSet() || t.dataDownloadDisallowed.Bool() || t.storage == nil {
		return
	}
	plan := streamPlan{
		p: p, t: t, now: time.Now(), target: p.streamTarget(), pending: p.wireState.NumRequests(),
		// The blocks we just lost to a faster peer must not come straight back.
		steal: p.needRequestUpdate != peerUpdateRequestsPeerCancelReason,
		seen:  make(map[pieceIndex]struct{}),
	}
	var known float64
	plan.swarmRate, known, plan.swarmTrip = t.streamSwarm()
	plan.newcomer = p.pace.rate == 0 && known >= streamFirstRate
	// The readers take turns, so none of them waits until another one has all it wants.
	readers := t.streamReaders()
	for turn, more := 0, true; more && !plan.full(); turn++ {
		more = false
		for i := range readers {
			r := &readers[i]
			for r.begin < r.end && t.piece(r.begin).ignoreForRequests() {
				r.begin++
			}
			if r.begin < r.end && !plan.full() {
				rescue := turn < streamRescuePieces || plan.needed() < streamRescueTime
				plan.piece(r.begin, rescue)
				r.begin++
				more = true
			}
		}
	}
	if !plan.full() {
		room := t.aheadRoom(plan.now) - len(plan.asks)
		if room > 0 {
			if room < plan.target-plan.pending {
				plan.target = plan.pending + room
			}
			for _, r := range readers {
				plan.further(r.end)
			}
			if !plan.full() {
				plan.rest()
			}
		} else if p.wireState.Interested() {
			plan.interested = true
		}
		if len(plan.asks) >= room {
			t.askLater(plan.now)
		}
	}
	if !plan.interested && p.wireState.Interested() && !p.allowSendNotInterested() {
		plan.interested = true
	}
	if !p.setInterested(plan.interested) {
		return
	}
	for _, r := range plan.asks {
		if !p.request(r) {
			return
		}
	}
}

// dropStaleRequests takes back what was asked for places nobody reads, so the peers are free for the
// place somebody waits for.
func (t *Torrent) dropStaleRequests() {
	for c := range t.conns {
		for r := range c.requestIndexes().Requests.IterateBitmapSnapshot {
			if t.piece(t.pieceIndexOfRequestIndex(r)).purePriority() < PiecePriorityReadahead {
				c.cancel(r)
			}
		}
	}
}

// streamHelper is a peer that can send late blocks of a piece.
type streamHelper struct {
	*PeerConn
	arrival, block time.Duration
	trip           time.Duration
	room           int
	keeps          int // The pieces in front of every reader that it doesn't let go of.
	freed          bool
}

// streamUrgent reports whether a block belongs to the first pieces of a reader. There can be a second one
// that reads the film's index.
func (t *Torrent) streamUrgent(r RequestIndex, pieces int) bool {
	i := t.pieceIndexOfRequestIndex(r)
	return t._readerNowPieces.RangeCardinality(max(0, i-pieces+1), i+1) != 0
}

// free takes back what the peer has to do for later. What is on its way already comes anyway, so asking
// somebody else for that would only bring it twice.
func (me *streamHelper) free(now time.Time) {
	if me.freed {
		return
	}
	me.freed = true
	for r := range me.requestIndexes().Requests.IterateBitmapSnapshot {
		if !me.t.streamUrgent(r, me.keeps) && me.t.requestLeft(r, now) > me.trip {
			me.cancel(r)
		}
	}
}

// A peer may have, or allow while choking, just one of the pieces we need. One that never sent
// anything only helps where nobody else can. A helper keeps what it has to do for the given number of
// pieces in front of a reader.
func (t *Torrent) streamHelpers(piece pieceIndex, keeps int, now time.Time) (ret []streamHelper) {
	_, measured := t.streamSoonest(piece)
	for c := range t.conns {
		if !c.canRequestPiece(piece) || measured && c.pace.rate == 0 {
			continue
		}
		rate, trip := c.streamPace()
		block := t.blockTime(rate)
		before, onWay := 0, 0
		for r := range c.requestIndexes().Requests.Iterator() {
			if t.requestLeft(r, now) <= trip {
				onWay++
			} else if t.streamUrgent(r, keeps) {
				before++
			}
		}
		room := c.streamTarget() - before - onWay
		if room <= 0 {
			continue
		}
		ret = append(ret, streamHelper{
			PeerConn: c, arrival: trip + time.Duration(before)*block, block: block, trip: trip,
			room: room, keeps: keeps, freed: before+onWay == c.wireState.NumRequests(),
		})
	}
	slices.SortFunc(ret, func(a, b streamHelper) int { return cmp.Compare(a.arrival, b.arrival) })
	return
}

// hurry is for a piece a reader waits for, and the pieces behind it. Every block that is late moves
// to the peer that can have it here first, in front of what that peer has to do for later.
func (t *Torrent) hurry(piece pieceIndex) {
	t.lockDomain()
	defer t.unlockDomain()
	if t.closed.IsSet() || !t.haveInfo() || t.dataDownloadDisallowed.Bool() || t.storage == nil || !t.streaming() ||
		!t._readerNowPieces.Contains(piece) || t.piece(piece).ignoreForRequests() {
		return
	}
	now := time.Now()
	rate, _, _ := t.streamSwarm()
	block := t.blockTime(rate)
	var ahead time.Duration
	for i := piece; i < t.numPieces() && (i < piece+streamRescuePieces || ahead < streamRescueTime); i++ {
		if p := t.piece(i); p.ignoreForRequests() || p.purePriority() == PiecePriorityNone {
			continue
		}
		helpers := t.streamHelpers(i, max(streamRescuePieces, i-piece+1), now)
		if len(helpers) != 0 {
			t.hurryPiece(i, helpers, now, ahead, block)
		}
		ahead += time.Duration(t.pieceNumPendingChunks(i)) * block
	}
}

func (t *Torrent) hurryPiece(piece pieceIndex, helpers []streamHelper, now time.Time, ahead, block time.Duration) {
	for r := range t.missingBlocks(piece) {
		holder := t.requestingPeer(r)
		for j := 0; j < len(helpers); j++ {
			h := &helpers[j]
			if holder != nil && !t.requestLate(r, now, max(h.arrival, ahead)) {
				break // The rest would take even longer.
			}
			if h.PeerConn == holder && !h.freed {
				h.free(now) // It has the block already, and is the soonest once the rest is out of its way.
				break
			}
			if h.PeerConn == holder || h.requestIndexes().Cancelled.Contains(r) {
				continue
			}
			h.free(now)
			if !h.setInterested(true) || !h.request(r) {
				// The last request can itself fill the write buffer.
				sent := t.requestingPeer(r) == h.PeerConn
				helpers = slices.Delete(helpers, j, j+1)
				if sent {
					break
				}
				j--
				continue
			}
			h.room--
			if h.room == 0 {
				helpers = slices.Delete(helpers, j, j+1)
			} else {
				// Only this peer's next arrival changed.
				h.arrival += h.block
				for j+1 < len(helpers) && helpers[j+1].arrival < helpers[j].arrival {
					helpers[j], helpers[j+1] = helpers[j+1], helpers[j]
					j++
				}
			}
			break
		}
		if len(helpers) == 0 {
			return
		}
		ahead += block
	}
}
