package engine

import (
	"cmp"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"time"

	"github.com/anacrolix/torrent"
)

// The file with the peers of a film, beside its description. Nine of ten addresses that a tracker names
// lead to nobody, so with these a film that was open before starts sooner, and also without the trackers.
const (
	peersFile     = "peers"
	keptPeers     = 30
	firstPeerSave = 10 * time.Second
	peerSave      = time.Minute
)

func meetPeers(t *torrent.Torrent, addresses []netip.AddrPort) {
	peers := make([]torrent.PeerInfo, 0, len(addresses))
	for _, address := range addresses {
		peers = append(peers, torrent.PeerInfo{Addr: net.TCPAddrFromAddrPort(address), Source: torrent.PeerSourceDirect})
	}
	t.AddPeers(peers)
}

// keepPeers saves the peers of a film until it is closed.
func (e *engine) keepPeers() {
	kept := loadAddresses(filepath.Join(e.path, peersFile), keptPeers)
	for wait := firstPeerSave; ; wait = peerSave {
		select {
		case <-time.After(wait):
			kept = e.rememberPeers(kept)
		case <-e.t.Closed():
			return
		}
	}
}

// rememberPeers returns what is in the file now.
func (e *engine) rememberPeers(kept []netip.AddrPort) []netip.AddrPort {
	best := bestPeers(e.t.PeerConns(), kept)
	path := filepath.Join(e.path, peersFile)
	if slices.Equal(best, kept) || saveAddresses(path, best) != nil {
		return kept
	}
	if isClosed(e.t) && loadInfo(e.path, e.infoHash) == nil {
		// The film was deleted meanwhile, and nothing of it may come back.
		_ = os.Remove(path)
		_ = os.Remove(e.path)
	}
	return best
}

// bestPeers begins with those who sent the most. The ones from before can be back tomorrow.
func bestPeers(connected []*torrent.PeerConn, before []netip.AddrPort) []netip.AddrPort {
	type sender struct {
		address netip.AddrPort
		sent    int64
	}
	var senders []sender
	for _, peer := range connected {
		stats := peer.Stats()
		address, err := netip.ParseAddrPort(peer.RemoteAddr.String())
		if sent := stats.BytesReadUsefulData.Int64(); err == nil && sent != 0 {
			senders = append(senders, sender{address, sent})
		}
	}
	slices.SortStableFunc(senders, func(a, b sender) int { return cmp.Compare(b.sent, a.sent) })
	best := make([]netip.AddrPort, 0, len(senders)+len(before))
	for _, s := range senders {
		best = append(best, s.address)
	}
	for _, address := range before {
		if !slices.Contains(best, address) {
			best = append(best, address)
		}
	}
	return best[:min(len(best), keptPeers)]
}
