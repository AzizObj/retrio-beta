package engine

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/anacrolix/torrent"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

// atHome is a tracker, a web server and a peer on this computer. It reports who gets a visit.
func atHome(t *testing.T) (trackers []string, peer net.Addr, visits chan string) {
	t.Helper()
	visits = make(chan string, 1000)
	udp, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	tcp, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	web := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { visits <- "http" }))
	t.Cleanup(func() { udp.Close(); tcp.Close(); web.Close() })
	go func() {
		for buffer := make([]byte, 100); ; {
			if _, _, err := udp.ReadFrom(buffer); err != nil {
				return
			}
			visits <- "udp"
		}
	}()
	go func() {
		for {
			conn, err := tcp.Accept()
			if err != nil {
				return
			}
			conn.Close()
			visits <- "peer"
		}
	}()
	_, udpPort, _ := net.SplitHostPort(udp.LocalAddr().String())
	return []string{
		"udp://127.0.0.1:" + udpPort + "/announce",
		"udp://localhost:" + udpPort + "/announce",
		web.URL + "/announce",
		strings.Replace(web.URL, "127.0.0.1", "localhost", 1) + "/announce",
	}, tcp.Addr(), visits
}

func visited(t *testing.T, onlyPublic bool, wait time.Duration) map[string]bool {
	t.Helper()
	trackers, peer, visits := atHome(t)
	em, err := New(types.Config{CacheRoot: t.TempDir(), Alone: true, DisableWebtorrent: true, OnlyPublic: onlyPublic})
	if err != nil {
		t.Fatal(err)
	}
	defer em.Close()
	m := em.(*manager)
	e, err := m.EnsureEngine("0123456789abcdef0123456789abcdef01234567", types.AddOptions{Trackers: trackers})
	if err != nil {
		t.Fatal(err)
	}
	e.(*engine).t.AddPeers([]torrent.PeerInfo{{Addr: peer}})
	seen := map[string]bool{}
	for deadline := time.After(wait); len(seen) < 3; {
		select {
		case kind := <-visits:
			seen[kind] = true
		case <-deadline:
			return seen
		}
	}
	return seen
}

func TestTorrentsDontReachTheHomeNetwork(t *testing.T) {
	t.Parallel()
	if seen := visited(t, true, 2*time.Second); len(seen) != 0 {
		t.Errorf("a torrent sent the engine to this computer: %v", seen)
	}
}

// Without the rule all of them get a visit, so the test above looks at the right places.
func TestTorrentsReachTheHomeNetworkWithoutTheRule(t *testing.T) {
	t.Parallel()
	if seen := visited(t, false, 10*time.Second); len(seen) != 3 {
		t.Errorf("only %v got a visit", seen)
	}
}

func TestOnlyPublicAddresses(t *testing.T) {
	cc := torrent.NewDefaultClientConfig()
	onlyPublic(cc)
	if !cc.DisableWebseeds {
		t.Error("web servers of torrents are allowed")
	}
	for address, blocked := range map[string]bool{
		"127.0.0.1": true, "192.168.1.1": true, "10.0.0.1": true, "::1": true, "fe80::1": true, "fd00::1": true,
		"::ffff:192.168.1.1": true, "64:ff9b::c0a8:101": true, "2002:c0a8:101::1": true, "224.0.0.1": true,
		"1.1.1.1": false, "2606:4700::1111": false, "64:ff9b::101:101": false,
	} {
		if _, found := cc.IPBlocklist.Lookup(net.ParseIP(address)); found != blocked {
			t.Errorf("the peer %s: blocked is %v, want %v", address, found, blocked)
		}
	}
	conn, err := cc.TrackerListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if _, err := conn.WriteTo([]byte("a"), conn.LocalAddr()); err == nil {
		t.Error("a packet went to this computer")
	}
	for _, dial := range []func(context.Context, string, string) (net.Conn, error){cc.TrackerDialContext, cc.HTTPDialContext} {
		listener, err := net.Listen("tcp4", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		if conn, err := dial(context.Background(), "tcp", listener.Addr().String()); err == nil {
			conn.Close()
			t.Error("a connection went to this computer")
		}
		listener.Close()
	}
}

func TestTorrentPacketsStayOffTheHomeNetwork(t *testing.T) {
	cc := torrent.NewDefaultClientConfig()
	onlyPublic(cc)
	if cc.ListenPacket == nil {
		t.Fatal("the torrent socket has no address guard")
	}
	conn, err := cc.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	for _, addr := range []net.Addr{conn.LocalAddr(), &net.UDPAddr{Port: 1}} {
		if _, err := conn.WriteTo(nil, addr); !errors.Is(err, errNotPublic) {
			t.Errorf("WriteTo(%v) = %v", addr, err)
		}
	}
}

func TestTrackerRefreshStaysOffTheHomeNetwork(t *testing.T) {
	trackers, _, visits := atHome(t)
	_ = fetchTrackerList(trackers[2], newTrackerClient("", true))
	for _, tracker := range trackers {
		if probeTracker(tracker, "", true) != probeMaxRTT {
			t.Error("a tracker probe reached a home address")
		}
	}
	select {
	case kind := <-visits:
		t.Errorf("tracker refresh sent %s traffic to a home address", kind)
	default:
	}
}

func TestWebSocketTrackerRefreshStaysOffTheHomeNetwork(t *testing.T) {
	var visits atomic.Int32
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		visits.Add(1)
		w.WriteHeader(http.StatusBadRequest)
	}))
	defer s.Close()
	address := "ws" + strings.TrimPrefix(s.URL, "http")
	probeTrackerWS(address, "", false)
	if got := visits.Load(); got != 1 {
		t.Fatalf("the unrestricted probe made %d visits", got)
	}
	probeTrackerWS(address, "", true)
	if got := visits.Load(); got != 1 {
		t.Errorf("the public-only probe made %d visits", got-1)
	}
}
