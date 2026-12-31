package engine

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/anacrolix/dht/v2"
)

type lookFunc = func(ctx context.Context, network, host string) ([]netip.Addr, error)

func testNames(path string, look lookFunc) *names {
	n := newNames(path)
	n.look = look
	n.here = func() netip.Addr { return netip.Addr{} }
	return n
}

func answers(ips ...string) lookFunc {
	return func(context.Context, string, string) (found []netip.Addr, err error) {
		for _, ip := range ips {
			found = append(found, netip.MustParseAddr(ip))
		}
		return found, nil
	}
}

func noAnswer(ctx context.Context, _, _ string) ([]netip.Addr, error) {
	<-ctx.Done()
	return nil, ctx.Err()
}

func expectAddress(t *testing.T, n *names, network, name, want string) {
	t.Helper()
	address, err := n.resolve(network, name)
	if err != nil || address.String() != want {
		t.Errorf("%s %s leads to %v, %v and not to %s", network, name, address, err, want)
	}
}

func TestViewerLeavesDuringATrackerLookup(t *testing.T) {
	started := make(chan struct{})
	n := testNames(filepath.Join(t.TempDir(), "names.json"), func(ctx context.Context, network, host string) ([]netip.Addr, error) {
		close(started)
		return noAnswer(ctx, network, host)
	})
	done := make(chan struct{})
	go func() { defer close(done); n.find("ip4", "tracker.example") }()
	<-started
	n.close()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("lookup still running")
	}
}

func TestATrackerIsFoundAtOnceAfterARestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "names.json")
	first := testNames(path, answers("1.2.3.4", "1.2.3.5"))
	expectAddress(t, first, "udp4", "Tracker.example:1337", "1.2.3.4:1337")
	first.save()

	second := testNames(path, noAnswer) // Nothing answers for a while.
	expectAddress(t, second, "udp4", "tracker.example:80", "1.2.3.4:80")
	if _, known := second.places["ip6 tracker.example"]; known {
		t.Error("the other network got the same address")
	}
}

func TestATrackerThatMovedIsFoundAgain(t *testing.T) {
	path := filepath.Join(t.TempDir(), "names.json")
	n := testNames(path, answers("5.6.7.8"))
	n.places["ip4 tracker.example"] = place{netip.MustParseAddr("1.2.3.4"), time.Now().Add(-time.Hour), netip.Addr{}}
	expectAddress(t, n, "udp4", "tracker.example:80", "1.2.3.4:80") // Nobody waits for the lookup.
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(time.Millisecond) {
		if address, err := n.resolve("udp4", "tracker.example:80"); err == nil && address.String() == "5.6.7.8:80" {
			return
		}
	}
	t.Error("the old address is still used")
}

func TestWithoutAConnectionTheOldAddressStays(t *testing.T) {
	n := testNames(filepath.Join(t.TempDir(), "names.json"), func(context.Context, string, string) ([]netip.Addr, error) {
		return nil, errors.New("no connection")
	})
	n.places["ip4 tracker.example"] = place{netip.MustParseAddr("1.2.3.4"), time.Now().Add(-time.Hour), netip.Addr{}}
	for range 20 {
		expectAddress(t, n, "udp4", "tracker.example:80", "1.2.3.4:80")
		time.Sleep(time.Millisecond)
	}
	if address, err := n.resolve("udp4", "nobody.example:80"); err == nil {
		t.Errorf("a name that nobody knows leads to %v", address)
	}
}

func TestManyFilmsAskForATrackerAtOnce(t *testing.T) {
	var lookups atomic.Int32
	n := testNames(filepath.Join(t.TempDir(), "names.json"), func(ctx context.Context, network, host string) ([]netip.Addr, error) {
		lookups.Add(1)
		time.Sleep(50 * time.Millisecond)
		return answers("1.2.3.4")(ctx, network, host)
	})
	var films sync.WaitGroup
	for range 50 {
		films.Go(func() { expectAddress(t, n, "udp4", "tracker.example:80", "1.2.3.4:80") })
	}
	films.Wait()
	if lookups.Load() != 1 {
		t.Errorf("it was looked up %d times", lookups.Load())
	}
}

func TestATorrentCantFillTheMemoryWithNames(t *testing.T) {
	path := filepath.Join(t.TempDir(), "names.json")
	n := testNames(path, answers("1.2.3.4"))
	for i := range 3 * maxNames {
		expectAddress(t, n, "udp4", fmt.Sprintf("t%d.example:80", i), "1.2.3.4:80")
	}
	if len(n.places) > maxNames || len(n.lookups) != 0 {
		t.Errorf("%d names, %d lookups", len(n.places), len(n.lookups))
	}
	if _, known := n.places[fmt.Sprintf("ip4 t%d.example", 3*maxNames-1)]; !known {
		t.Error("the newest name was forgotten")
	}
}

func TestOldAndDamagedNamesAreLookedUp(t *testing.T) {
	path := filepath.Join(t.TempDir(), "names.json")
	for _, file := range []string{
		"", "{", "[]", "null", `{"ip4 tracker.example":{"address":"","seen":"2026-12-24T00:00:00Z"}}`,
		`{"ip4 tracker.example":{"address":"9.9.9.9","seen":"2020-01-01T00:00:00Z"}}`,
		`{"ip4 tracker.example":{"address":"999","seen":"2026-12-24T00:00:00Z"}}`,
	} {
		if err := os.WriteFile(path, []byte(file), 0o600); err != nil {
			t.Fatal(err)
		}
		expectAddress(t, testNames(path, answers("1.2.3.4")), "udp4", "tracker.example:80", "1.2.3.4:80")
	}
}

func TestAnAddressNeedsNoLookup(t *testing.T) {
	n := testNames(filepath.Join(t.TempDir(), "names.json"), noAnswer)
	expectAddress(t, n, "udp4", "1.2.3.4:80", "1.2.3.4:80")
	expectAddress(t, n, "udp6", "[2001:db8::1]:80", "[2001:db8::1]:80")
	for _, wrong := range []string{"", "tracker.example", "1.2.3.4:99999", ":::"} {
		if address, err := n.resolve("udp4", wrong); err == nil && address.IP != nil {
			t.Errorf("%q leads to %v", wrong, address)
		}
	}
}

func nodeStrings(nodes []dht.Addr) map[string]bool {
	ret := make(map[string]bool)
	for _, node := range nodes {
		ret[node.String()] = true
	}
	return ret
}

func TestTheDHTBeginsWithTheNodesFromLastTime(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "dht-nodes")
	saved := []netip.AddrPort{netip.MustParseAddrPort("1.2.3.4:5"), netip.MustParseAddrPort("[2001:db8::1]:6")}
	if err := saveAddresses(path, saved); err != nil {
		t.Fatal(err)
	}
	nodes := newDHTNodes(path, testNames(filepath.Join(dir, "names.json"), noAnswer), "")
	begin := time.Now()
	for network, want := range map[string]string{"udp4": "1.2.3.4:5", "udp6": "[2001:db8::1]:6"} {
		if found := nodeStrings(nodes.start(network)); len(found) != 1 || !found[want] {
			t.Errorf("%s begins with %v", network, found)
		}
	}
	if took := time.Since(begin); took > nodeNames {
		t.Errorf("it waited %v for names", took)
	}
}

func TestTheFirstTimeTheDHTWaitsForOneName(t *testing.T) {
	dir := t.TempDir()
	nodes := newDHTNodes(filepath.Join(dir, "dht-nodes"), testNames(filepath.Join(dir, "names.json"),
		func(ctx context.Context, network, host string) ([]netip.Addr, error) {
			if host != "slow.example" {
				return noAnswer(ctx, network, host)
			}
			time.Sleep(nodeNames + 100*time.Millisecond)
			return answers("5.6.7.8")(ctx, network, host)
		}), " , slow.example:9 ,")
	if found := nodeStrings(nodes.start("udp4")); len(found) != 1 || !found["5.6.7.8:9"] {
		t.Errorf("it begins with %v", found)
	}
}

func TestAnotherNetworkIsAskedAgain(t *testing.T) {
	n := testNames(filepath.Join(t.TempDir(), "names.json"), answers("1.2.3.4"))
	here := netip.MustParseAddr("10.0.0.2")
	n.here = func() netip.Addr { return here }
	asked := 0
	count := func(look lookFunc) lookFunc {
		return func(ctx context.Context, network, host string) ([]netip.Addr, error) {
			asked++
			return look(ctx, network, host)
		}
	}
	expectAddress(t, n, "udp4", "tracker.example:80", "1.2.3.4:80")

	// The same network: nobody is asked.
	n.look = count(answers("5.6.7.8"))
	expectAddress(t, n, "udp4", "tracker.example:80", "1.2.3.4:80")
	if asked != 0 {
		t.Error("asked again on the same network")
	}
	// A VPN came up: the new address is there at once.
	here = netip.MustParseAddr("10.8.0.2")
	expectAddress(t, n, "udp4", "tracker.example:80", "5.6.7.8:80")

	// Another one, where nobody answers: the old address is better than none, and only the first one waits.
	here = netip.MustParseAddr("10.9.0.2")
	n.look = func(context.Context, string, string) ([]netip.Addr, error) { return nil, errors.New("no such host") }
	expectAddress(t, n, "udp4", "tracker.example:80", "5.6.7.8:80")
	n.look = noAnswer
	begin := time.Now()
	expectAddress(t, n, "udp4", "tracker.example:80", "5.6.7.8:80")
	if waited := time.Since(begin); waited > moveTime/2 {
		t.Errorf("waited %s again", waited)
	}
	// Without a network nothing changes.
	here = netip.Addr{}
	expectAddress(t, n, "udp4", "tracker.example:80", "5.6.7.8:80")
	n.close()
}

func TestTheWayOutIsKnownWithoutAskingAnybody(t *testing.T) {
	begin := time.Now()
	from := wayOut()
	if time.Since(begin) > time.Second {
		t.Error("it takes too long")
	}
	if from.IsValid() && (from.IsUnspecified() || from.IsLoopback()) {
		t.Errorf("not a way out: it is not one of this computer")
	}
}
