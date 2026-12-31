package torrent

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"testing"
	"time"

	qt "github.com/go-quicktest/qt"
	"github.com/google/btree"
)

func at(address string) PeerRemoteAddr { return netip.MustParseAddrPort(address) }

func waitingPeers(addresses ...string) prioritizedPeers {
	ret := prioritizedPeers{om: btree.New(32), getPrio: func(p PeerInfo) peerPriority {
		for i, address := range addresses {
			if p.Addr.String() == address {
				return peerPriority(len(addresses) - i)
			}
		}
		return 0
	}}
	for _, address := range addresses {
		ret.Add(PeerInfo{Addr: at(address)})
	}
	return ret
}

func TestANetworkThatLetsNobodyInWaitsForTheOthers(t *testing.T) {
	peers := waitingPeers("1.2.0.1:1", "1.2.0.2:1", "1.2.0.3:1", "[2001:db8::1]:1", "5.6.0.1:1")
	cl := newTestingClient(t)
	tor := cl.newTorrentForTesting()
	next := func() string {
		peer := peers.popNext(tor.networks)
		tor.networkTried(peer.Addr)
		return peer.Addr.String()
	}
	// The best one first, then one of every other network.
	qt.Check(t, qt.Equals(next(), "1.2.0.1:1"))
	qt.Check(t, qt.Equals(next(), "[2001:db8::1]:1"))
	tor.networkLetUsIn(at("1.2.0.1:1")) // Then the rest of its network isn't behind any more.
	qt.Check(t, qt.Equals(next(), "1.2.0.2:1"))
	qt.Check(t, qt.Equals(next(), "5.6.0.1:1"))
	qt.Check(t, qt.Equals(next(), "1.2.0.3:1"))
	qt.Check(t, qt.Equals(peers.Len(), 0))
}

func TestAPeerSomebodyVouchesForDoesntWait(t *testing.T) {
	peers := waitingPeers("1.2.0.1:1", "5.6.0.1:1")
	peers.Add(PeerInfo{Addr: at("1.2.0.9:1"), Trusted: true})
	networks := map[netip.Prefix]networkTries{networkOf(at("1.2.0.9:1")): {unanswered: 9}}
	qt.Check(t, qt.Equals(peers.popNext(networks).Addr.String(), "1.2.0.9:1"))
	qt.Check(t, qt.Equals(peers.popNext(networks).Addr.String(), "5.6.0.1:1"))
}

func TestStrangersCantFillTheMemoryWithNetworks(t *testing.T) {
	tor := newTestingClient(t).newTorrentForTesting()
	for i := range 3 * maxNetworks {
		tor.networkTried(at(fmt.Sprintf("%d.%d.0.1:1", 1+i>>8, i&255)))
		if len(tor.networks) > maxNetworks {
			t.Fatal(len(tor.networks), "networks")
		}
	}
}

func TestWhoHangsUpIsAskedInTheOtherWayOnlyOnce(t *testing.T) {
	tor := newTestingClient(t).newTorrentForTesting()
	tor.networkTried(at("1.2.0.1:1"))
	tor.networkTried(at("1.2.0.2:1"))
	qt.Check(t, qt.IsFalse(tor.networkHungUp(at("1.2.0.1:1"))))
	qt.Check(t, qt.IsTrue(tor.networkHungUp(at("1.2.0.2:1"))))
	qt.Check(t, qt.IsFalse(tor.networkHungUp(at("5.6.0.1:1")))) // Another network.
	tor.networkLetUsIn(at("1.2.0.3:1"))
	tor.networkTried(at("1.2.0.4:1"))
	qt.Check(t, qt.IsFalse(tor.networkHungUp(at("1.2.0.4:1"))))
}

func TestTheFirstPeersAreAskedInTheWayThatTheyTake(t *testing.T) {
	cl := newTestingClient(t)
	tor := cl.newTorrentForTesting()
	begins := func() bool { return tor.nextHandshake().Preferred }

	cl.config.HeaderObfuscationPolicy = HeaderObfuscationPolicy{Preferred: true}
	qt.Check(t, qt.IsFalse(begins()))
	cl.tookHandshake(true) // Our provider cuts what it can read.
	qt.Check(t, qt.IsTrue(begins()))
	cl.tookHandshake(false)
	qt.Check(t, qt.IsFalse(begins()))
	for range fewPeers {
		tor.conns[new(PeerConn)] = struct{}{}
	}
	qt.Check(t, qt.IsTrue(begins())) // Nobody waits any more.
	clear(tor.conns)

	cl.config.HeaderObfuscationPolicy = HeaderObfuscationPolicy{Preferred: true, RequirePreferred: true}
	qt.Check(t, qt.IsTrue(begins())) // Whoever asks for nothing but encryption gets it from the first word.
	cl.config.HeaderObfuscationPolicy = HeaderObfuscationPolicy{}
	qt.Check(t, qt.IsFalse(begins()))
}

type testingDialer struct {
	answer time.Duration // Zero never answers.
	dialed chan struct{}
}

func (d testingDialer) DialerNetwork() string { return "test" }

func (d testingDialer) Dial(ctx context.Context, _ string) (net.Conn, error) {
	close(d.dialed)
	if d.answer != 0 {
		select {
		case <-time.After(d.answer):
			c, _ := net.Pipe()
			return c, nil
		case <-ctx.Done():
		}
	}
	<-ctx.Done()
	return nil, errors.New("nobody there")
}

func TestTheSlowWayIsOnlyForThoseWhoDontAnswerToTheFastOne(t *testing.T) {
	const headStart = 100 * time.Millisecond
	dial := func(fast, slow time.Duration) (first Dialer, slowDialed bool) {
		ctx, cancel := context.WithTimeout(context.Background(), 5*headStart)
		defer cancel()
		quick, late := testingDialer{fast, make(chan struct{})}, testingDialer{slow, make(chan struct{})}
		pool := dialPool{resCh: make(chan DialResult), addr: "1.2.3.4:5", won: make(chan struct{})}
		pool.add(ctx, quick)
		pool.addAfter(ctx, late, headStart)
		res := pool.getFirst()
		if res.Conn != nil {
			first = res.Dialer
			res.Conn.Close()
		}
		pool.drainAndCloseRemainingDials()
		select {
		case <-late.dialed:
			slowDialed = true
		default:
		}
		return
	}
	first, slowDialed := dial(headStart/10, headStart/10)
	qt.Check(t, qt.Equals(first.(testingDialer).answer, headStart/10))
	qt.Check(t, qt.IsFalse(slowDialed))
	first, _ = dial(0, headStart/5)
	qt.Check(t, qt.Equals(first.(testingDialer).answer, headStart/5))
	first, _ = dial(0, 0)
	qt.Check(t, qt.IsNil(first))
}
