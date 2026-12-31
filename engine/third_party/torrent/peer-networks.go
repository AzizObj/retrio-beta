package torrent

import (
	"math"
	"net/netip"

	"github.com/google/btree"
)

const (
	// Until this many peers are connected somebody waits for the film.
	fewPeers = 15
	// Strangers name the addresses, so there is no end to the networks.
	maxNetworks = 1 << 10
)

// networkTries says how the connections to one network went since it last let us in. A swarm holds
// many addresses of a few networks where every one takes the connection and hangs up at the first
// word, and they would take the turns of everybody else.
type networkTries struct {
	unanswered int  // Tries that led to no peer, or not yet.
	hangsUp    bool // Somebody there took the connection and ended it.
}

// networkOf is the part of an address that a provider shares out. Addresses without one, such as
// those of WebRTC, count as one network.
func networkOf(addr PeerRemoteAddr) netip.Prefix {
	known, err := addrPortFromPeerRemoteAddr(addr)
	if err != nil {
		return netip.Prefix{}
	}
	ip, bits := known.Addr().Unmap(), 16
	if ip.Is6() {
		bits = 32
	}
	network, _ := ip.Prefix(bits)
	return network
}

func (t *Torrent) networkTried(addr PeerRemoteAddr) {
	network := networkOf(addr)
	tries, known := t.networks[network]
	if t.networks == nil || !known && len(t.networks) == maxNetworks {
		t.networks = make(map[netip.Prefix]networkTries)
	}
	tries.unanswered++
	t.networks[network] = tries
}

func (t *Torrent) networkLetUsIn(addr PeerRemoteAddr) { delete(t.networks, networkOf(addr)) }

// networkHungUp returns whether the network was known for it.
func (t *Torrent) networkHungUp(addr PeerRemoteAddr) (known bool) {
	t.cl.lock()
	defer t.cl.unlock()
	network := networkOf(addr)
	tries, ok := t.networks[network]
	known = tries.hangsUp
	if ok {
		tries.hangsUp = true
		t.networks[network] = tries
	}
	return known
}

// popNext takes the best peer of the network with the fewest tries that led to nobody.
func (me *prioritizedPeers) popNext(networks map[netip.Prefix]networkTries) PeerInfo {
	var next prioritizedPeersItem
	fewest := math.MaxInt
	me.om.Descend(func(i btree.Item) bool {
		item := i.(prioritizedPeersItem)
		if tries := networks[item.network].unanswered; tries < fewest {
			next, fewest = item, tries
		}
		return fewest != 0 && !next.p.Trusted
	})
	me.om.Delete(next)
	return next.p
}

// nextHandshake chooses how to begin with the next peer. The plain handshake is answered a third of a
// second sooner than the encrypted one, and by a quarter of the peers a whole second sooner. That counts
// while there are few peers. Some providers cut what they can read, so whoever hangs up gets the encrypted
// one after it, and where that is what helps it comes first.
func (t *Torrent) nextHandshake() HeaderObfuscationPolicy {
	policy := t.cl.config.HeaderObfuscationPolicy
	if policy.Preferred && !policy.RequirePreferred && len(t.conns) < fewPeers {
		policy.Preferred = t.cl.neededEncryption > t.cl.plainWasFine
	}
	return policy
}

// tookHandshake remembers what a peer took that was asked in the plain way first.
func (cl *Client) tookHandshake(encrypted bool) {
	if encrypted {
		cl.neededEncryption++
	} else {
		cl.plainWasFine++
	}
}
