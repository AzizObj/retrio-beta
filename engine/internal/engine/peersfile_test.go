package engine

import (
	"fmt"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/anacrolix/torrent"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

func TestAFilmFromYesterdayFindsItsPeersWithoutATracker(t *testing.T) {
	s := newSwarm(t, 1<<18, 4<<20)
	dir := t.TempDir()
	first := start(t, dir)
	e := s.add(t, first)
	good, silent := &peer{rate: 20 << 20}, &peer{stops: -1, rate: 1 << 20}
	s.peers(t, e, good, silent)
	s.expect(t, e.watch(t), 0, 1<<20)
	e.rememberPeers(nil)
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}

	// Only the info hash is known now, and there is nobody to ask for peers.
	added, err := start(t, dir).EnsureEngine(s.infoHash(), types.AddOptions{})
	if err != nil {
		t.Fatal(err)
	}
	s.expect(t, added.(*engine).watch(t), 2<<20, 1<<20)
	kept := loadAddresses(filepath.Join(e.path, peersFile), keptPeers)
	if len(kept) != 1 || kept[0].String() != good.listen.Addr().String() {
		t.Errorf("kept %v and not just the one that sent something", kept)
	}
}

func TestADeletedFilmLeavesNoPeersBehind(t *testing.T) {
	s := newSwarm(t, 1<<18, 1<<20)
	m := start(t, t.TempDir())
	e := s.add(t, m)
	s.peers(t, e, &peer{rate: 20 << 20})
	s.expect(t, e.watch(t), 0, 1<<20)
	before := []netip.AddrPort{netip.MustParseAddrPort("1.2.3.4:5")}
	if err := m.RemoveEngine(s.infoHash()); err != nil {
		t.Fatal(err)
	}
	e.rememberPeers(nil) // It was about to.
	if _, err := os.Stat(e.path); !os.IsNotExist(err) {
		t.Errorf("the folder is back: %v", err)
	}
	// Deleting takes a while, and then the folder can still be there.
	if err := os.MkdirAll(e.path, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := saveAddresses(filepath.Join(e.path, peersFile), before); err != nil {
		t.Fatal(err)
	}
	e.rememberPeers(append(before, before...))
	if _, err := os.Stat(e.path); !os.IsNotExist(err) {
		t.Errorf("the folder stayed: %v", err)
	}
}

func TestThePeersFromBeforeStayUntilThereAreBetterOnes(t *testing.T) {
	var before []netip.AddrPort
	for i := range 2 * keptPeers {
		before = append(before, netip.MustParseAddrPort(fmt.Sprintf("1.2.3.%d:5", i)))
	}
	if best := bestPeers([]*torrent.PeerConn{}, before); !slices.Equal(best, before[:keptPeers]) {
		t.Errorf("got %v", best)
	}
}

func TestADamagedListOfPeersIsNoProblem(t *testing.T) {
	path := filepath.Join(t.TempDir(), peersFile)
	text := "\x00\xff\n1.2.3.4\n\n1.2.3.4:99999\n1.2.3.4:5\r\n" + strings.Repeat("x", 1<<16) + "\n[2001:db8::1]:6\n1.2.3.4:7"
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := fmt.Sprint(loadAddresses(path, 2)); got != "[1.2.3.4:5 [2001:db8::1]:6]" {
		t.Errorf("got %s", got)
	}
}
