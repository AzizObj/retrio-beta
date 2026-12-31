package engine

import (
	"bytes"
	"context"
	"encoding/binary"
	"io"
	"math/rand/v2"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/bencode"
	"github.com/anacrolix/torrent/metainfo"
)

// These tests are about the viewer: the right bytes, soon, whatever the other computers do. The requests
// themselves are in third_party/torrent/stream-requests.go.

// within fails when something takes longer than a viewer would accept.
func within(t *testing.T, limit time.Duration, what string, do func()) {
	t.Helper()
	started := time.Now()
	do()
	if took := time.Since(started); took > limit {
		t.Errorf("%s took %v, more than %v", what, took.Round(time.Millisecond), limit)
	}
}

func watchPieces(t *testing.T, e *engine, ahead int64) torrent.Reader {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	r := e.t.NewReader()
	r.SetContext(ctx)
	r.SetReadahead(ahead)
	t.Cleanup(func() {
		cancel()
		_ = r.Close()
	})
	return r
}

func TestAStrangerSendsTooManyBlocksToNumber(t *testing.T) {
	// Small blocks exercise the same limit without a large piece list.
	info, err := bencode.Marshal(metainfo.Info{
		Name: "film.mkv", Length: 5 << 30, PieceLength: 1 << 30, Pieces: make([]byte, 5*20),
	})
	if err != nil {
		t.Fatal(err)
	}
	tor, _ := start(t, t.TempDir()).client.AddTorrentOpt(torrent.AddTorrentOpts{
		InfoHash: (&metainfo.MetaInfo{InfoBytes: info}).HashInfoBytes(), ChunkSize: 1, DeferStorageOpen: true,
	})
	if err := tor.SetInfoBytes(info); err == nil {
		t.Fatal("accepted overlapping block numbers")
	}
}

func TestAStrangerAllowsOnlyTheFirstPiece(t *testing.T) {
	const piece = 32 << 10
	s := newSwarm(t, piece, 3*piece)
	e := s.add(t, start(t, t.TempDir()))
	r := watchPieces(t, e, 3*piece)
	var forbidden atomic.Bool
	s.peers(t, e, &peer{
		rate: 128 << 10, choked: true,
		hello: slices.Concat(message(14), message(17, make([]byte, 4))),
		observe: func(data []byte) {
			if data[0] == 6 && binary.BigEndian.Uint32(data[1:]) != 0 {
				forbidden.Store(true)
			}
		},
	})
	s.expect(t, r, 0, 1)
	if forbidden.Load() {
		t.Error("asked for a piece the stranger didn't allow")
	}
}

func TestAPeerGoesQuietDuringARefill(t *testing.T) {
	s := newSwarm(t, 1<<20, 1<<20)
	cfg := torrent.NewDefaultClientConfig()
	cfg.DataDir = t.TempDir()
	cfg.NoDHT, cfg.DisableTrackers, cfg.DisableIPv6, cfg.DisableUTP = true, true, true, true
	cfg.NoDefaultPortForwarding = true
	cfg.ListenPort = 0
	cfg.ListenHost = func(string) string { return "127.0.0.1" }
	var requests atomic.Int32
	cfg.Callbacks.SentRequest = []func(torrent.PeerRequestEvent){func(torrent.PeerRequestEvent) {
		// The first eight went out before we knew the speed. Pause in the next batch.
		if requests.Add(1) == 9 {
			time.Sleep(300 * time.Millisecond)
		}
	}}
	client, err := torrent.NewClient(cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { client.Close() })
	tor, err := client.AddTorrent(s.meta)
	if err != nil {
		t.Fatal(err)
	}
	e := &engine{t: tor}
	r := watchPieces(t, e, 1<<20)
	s.peers(t, e, &peer{rate: 4 << 20, trip: 10 * time.Millisecond})
	s.expect(t, r, 0, 1)
}

func TestANewPeerHasTheEndOfTheFilm(t *testing.T) {
	const piece = 16 << 10
	for _, tc := range []struct {
		name  string
		first *peer
	}{
		{"missing the end", &peer{rate: 16 << 20, hello: message(4, make([]byte, 4))}},
		{"went quiet", &peer{rate: 16 << 20, stops: piece}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := newSwarm(t, piece, 2*piece)
			e := s.add(t, start(t, t.TempDir()))
			r := watchPieces(t, e, piece)
			s.peers(t, e, tc.first)
			s.expect(t, r, 0, piece)
			s.peers(t, e, &peer{rate: 1 << 20})
			s.expect(t, r, piece, 1)
		})
	}
}

func TestAStrangerTakesBackItsOffer(t *testing.T) {
	s := newSwarm(t, 256<<10, 256<<10)
	e := s.add(t, start(t, t.TempDir()))
	r := watchPieces(t, e, 1)
	asked := make(chan struct{})
	first := sync.OnceFunc(func() { close(asked) })
	s.peers(t, e, &peer{withdraw: true, observe: func(data []byte) {
		if data[0] == 6 {
			first()
		}
	}})
	e.t.DownloadAll()
	select {
	case <-asked:
	case <-time.After(time.Second):
		t.Fatal("the first peer was never asked")
	}
	s.peers(t, e, &peer{rate: 4 << 20})
	s.expect(t, r, 0, len(s.film))
}

func TestTwoViewersWaitAtDifferentPlaces(t *testing.T) {
	const piece = 512 << 10
	s := newSwarm(t, piece, 5*piece)
	e := s.add(t, start(t, t.TempDir()))
	var cancelled atomic.Int32
	s.peers(t, e, &peer{rate: 2 << 20, trip: 50 * time.Millisecond, observe: func(data []byte) {
		if data[0] == 8 {
			cancelled.Add(1)
		}
	}})
	var viewers sync.WaitGroup
	for _, offset := range []int{0, 4 * piece} {
		r := watchPieces(t, e, 1)
		viewers.Go(func() { s.expect(t, r, offset, 1) })
	}
	viewers.Wait()
	if n := cancelled.Load(); n != 0 {
		t.Errorf("cancelled %d blocks while both viewers were waiting", n)
	}
}

func TestAJumpMovesALateBlockBeforeTheFirstTick(t *testing.T) {
	const piece = 512 << 10
	s := newSwarm(t, piece, piece+16<<10)
	tor, err := start(t, t.TempDir()).client.AddTorrent(s.meta)
	if err != nil {
		t.Fatal(err)
	}
	e := &engine{t: tor}
	r := watchPieces(t, e, 1)
	tor.DownloadAll()
	// One peer has the last block, the other has a full queue for the beginning.
	late, full, moved := make(chan struct{}, 1), make(chan struct{}, 1), make(chan struct{}, 1)
	wait := func(ch chan struct{}, what string) {
		t.Helper()
		select {
		case <-ch:
		case <-time.After(time.Second):
			t.Fatal(what)
		}
	}
	s.peers(t, e, &peer{stops: -1, hello: message(4, []byte{0, 0, 0, 1}), observe: func(data []byte) {
		if data[0] == 6 {
			late <- struct{}{}
		}
	}})
	wait(late, "nobody asked for the end")
	time.Sleep(400 * time.Millisecond)
	var asked atomic.Int32
	s.peers(t, e, &peer{stops: -1, observe: func(data []byte) {
		if data[0] != 6 {
			return
		}
		if binary.BigEndian.Uint32(data[1:]) == 1 {
			moved <- struct{}{}
		} else if asked.Add(1) == 8 {
			full <- struct{}{}
		}
	}})
	wait(full, "the second queue never filled")
	// Move the window without letting the reader's timer rescue the block.
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	r.SetContext(ctx)
	if _, err := r.Seek(piece, io.SeekStart); err != nil {
		t.Fatal(err)
	}
	_, _ = r.Read(make([]byte, 1))
	wait(moved, "the second peer didn't take over the late block")
}

func TestViewersGetTheirBytes(t *testing.T) {
	s := newSwarm(t, 256<<10, 48<<20)
	e := s.add(t, start(t, t.TempDir()), s.share(t, 0), s.share(t, 300<<10), s.share(t, 2<<20))
	var viewers sync.WaitGroup
	for n := range 3 {
		viewers.Go(func() {
			r := e.watch(t)
			dice := rand.New(rand.NewPCG(1, uint64(n)))
			s.expect(t, r, 0, 1<<20)
			s.expect(t, r, len(s.film)-70_000, 70_000)
			for range 12 {
				length := 1 + dice.IntN(2<<20)
				s.expect(t, r, dice.IntN(len(s.film)-length), length)
			}
		})
	}
	viewers.Wait()
}

func TestASpeedLimitNeverHoldsTheViewerBack(t *testing.T) {
	const limit = 512 << 10
	// Leave background work beyond the 64 MiB read position, maximum readahead and tail.
	s := newSwarm(t, 256<<10, 144<<20)
	m := start(t, t.TempDir())
	applyRateLimit(m.downLimiter, limit, false)
	e := s.add(t, m, s.share(t, 0))
	r := e.watch(t)
	within(t, 5*time.Second, "reading what the limit allows in a minute", func() { s.expect(t, r, 0, 32<<20) })
	within(t, 2*time.Second, "a jump", func() { s.expect(t, r, 60<<20, 4<<20) })
	within(t, 3*time.Second, "what the viewer needs next", func() {
		for e.t.ReadersWait() {
			time.Sleep(20 * time.Millisecond)
		}
	})
	// The viewer has all he can use for a while. What nobody waits for keeps to the limit. Without the debt
	// he made, or it would come after a minute.
	m.downLimiter.ReserveN(time.Now(), int(m.downLimiter.Tokens()))
	applyRateLimit(m.downLimiter, 2*limit, false)
	time.Sleep(500 * time.Millisecond)
	before := e.t.BytesCompleted()
	time.Sleep(3 * time.Second)
	if got := e.t.BytesCompleted() - before; got < 4*limit || got > 8*limit {
		t.Errorf("%d KB arrived in three seconds, the limit is %d", got>>10, 6*limit>>10)
	}
}

func TestADamagedPieceComesAgain(t *testing.T) {
	s := newSwarm(t, 256<<10, 12<<20)
	e := s.add(t, start(t, t.TempDir()))
	liar := &peer{host: "127.0.0.2", rate: 20 << 20, trip: 10 * time.Millisecond, lies: true}
	s.peers(t, e, liar, &peer{rate: 5 << 20, trip: 50 * time.Millisecond})
	within(t, 8*time.Second, "the film beside a computer that lies", func() { s.expect(t, e.watch(t), 0, len(s.film)) })
	if liar.sent.Load() == 0 {
		t.Error("nobody asked the computer that lies")
	}
}

func TestComputersThatStopSending(t *testing.T) {
	s := newSwarm(t, 512<<10, 64<<20)
	e := s.add(t, start(t, t.TempDir()))
	leaver := &peer{rate: 4 << 20, trip: 40 * time.Millisecond}
	stuck := &peer{rate: 20 << 20, trip: 20 * time.Millisecond, stops: 1 << 20}
	s.peers(t, e, leaver, stuck, &peer{rate: 6 << 20, trip: 40 * time.Millisecond})
	r := e.watch(t)
	s.expect(t, r, 0, 2<<20)
	time.AfterFunc(200*time.Millisecond, leaver.leave)
	for _, at := range []int{30 << 20, 10 << 20, 50 << 20, 20 << 20} {
		within(t, 1500*time.Millisecond, "a jump", func() { s.expect(t, r, at, 2<<20) })
	}
	if stuck.sent.Load() < stuck.stops {
		t.Error("the computer that stops was never asked")
	}
}

func TestBigPiecesComeFromEverybody(t *testing.T) {
	s := newSwarm(t, 8<<20, 96<<20)
	e := s.add(t, start(t, t.TempDir()))
	for range 4 {
		s.peers(t, e, &peer{rate: 4 << 20, trip: 40 * time.Millisecond})
	}
	r := e.watch(t)
	s.expect(t, r, 0, 1)
	// One computer alone would take two seconds for a piece, all of them half of one.
	for _, at := range []int{64 << 20, 32 << 20} {
		within(t, 1500*time.Millisecond, "a jump", func() { s.expect(t, r, at, 1) })
	}
}

// TestRestlessViewers is for crashes and for viewers that wait forever: many open, jump and leave while
// the computers come and go.
func TestRestlessViewers(t *testing.T) {
	s := newSwarm(t, 128<<10, 24<<20)
	e := s.add(t, start(t, t.TempDir()), s.share(t, 0), s.share(t, 1<<20))
	ended := time.Now().Add(6 * time.Second)
	var all sync.WaitGroup
	for n := range 8 {
		all.Go(func() {
			dice := rand.New(rand.NewPCG(2, uint64(n)))
			for time.Now().Before(ended) {
				r, _, err := e.NewReader(0)
				if err != nil {
					t.Error(err)
					return
				}
				for range dice.IntN(4) {
					at := dice.IntN(len(s.film) - 100_000)
					_, _ = r.Seek(int64(at), io.SeekStart)
					got := make([]byte, dice.IntN(100_000))
					if dice.IntN(3) == 0 { // It leaves in the middle of a read.
						go func() { time.Sleep(time.Duration(dice.IntN(5)) * time.Millisecond); _ = r.Close() }()
						_, _ = io.ReadFull(r, got)
						break
					}
					if _, err := io.ReadFull(r, got); err != nil || !bytes.Equal(got, s.film[at:at+len(got)]) {
						t.Errorf("wrong bytes at %d: %v", at, err)
					}
				}
				_ = r.Close()
			}
		})
	}
	all.Go(func() {
		for time.Now().Before(ended) {
			guest := s.share(t, 3<<20)
			e.t.AddClientPeer(guest)
			time.Sleep(400 * time.Millisecond)
			guest.Close()
		}
	})
	all.Wait()
	s.expect(t, e.watch(t), 0, len(s.film))
}

// This is a swarm as it is on the internet: peers of every speed and distance, and some that let us in and
// never send a block. The pieces those are asked for are the first ones. What is taken from them or from a
// slow one can come from both, so that has to stay rare.
func TestAStartAndJumpsAmongManyPeers(t *testing.T) {
	s := newSwarm(t, 256<<10, 48<<20)
	e := s.add(t, start(t, t.TempDir()))
	r := e.watch(t)
	for i, megabytes := range []float64{0.5, 1, 0, 2, 0.5, 0, 3, 1, 0, 6, 2, 0, 4, 0.7} {
		p := &peer{rate: megabytes * (1 << 20), trip: time.Duration(60+i*37%160) * time.Millisecond}
		if megabytes == 0 {
			p.rate, p.stops = 1<<20, -1
		}
		s.peers(t, e, p)
	}
	within(t, 1300*time.Millisecond, "the first four megabytes", func() { s.expect(t, r, 0, 4<<20) })
	for _, at := range []int{20 << 20, 8 << 20, 36 << 20} {
		within(t, 900*time.Millisecond, "a jump", func() { s.expect(t, r, at, 4<<20) })
	}
	stats := e.t.Stats()
	useful, all := stats.BytesReadUsefulData.Int64(), stats.BytesReadData.Int64()
	if twice := all - useful; twice > all/10 {
		t.Errorf("%d of %d KB came twice", twice>>10, all>>10)
	}
}
