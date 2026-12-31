package engine

import (
	"net"
	"net/netip"
	"slices"
	"strings"
	"time"

	"github.com/anacrolix/dht/v2"
	"github.com/anacrolix/torrent"
)

const (
	keptNodes     = 60 // Of each network.
	firstNodeSave = time.Minute
	nodeSave      = 10 * time.Minute
	// How long to wait for the names of the nodes that everybody knows: with nothing else, and with the nodes
	// from last time.
	nodeNames     = time.Second
	moreNodeNames = 50 * time.Millisecond
)

// dhtNodes is where the engine begins in the DHT: with the nodes that answered last time and the ones that
// everybody knows. Any one of them is enough.
type dhtNodes struct {
	path  string
	names *names
	hosts []string
}

// newDHTNodes takes more hosts than those that everybody knows, separated by commas.
func newDHTNodes(path string, names *names, more string) *dhtNodes {
	hosts := slices.Clone(dht.DefaultGlobalBootstrapHostPorts)
	for host := range strings.SplitSeq(more, ",") {
		if host = strings.TrimSpace(host); host != "" {
			hosts = append(hosts, host)
		}
	}
	return &dhtNodes{path, names, hosts}
}

// start returns nodes of a network, udp4 or udp6.
func (d *dhtNodes) start(network string) (nodes []dht.Addr) {
	for _, address := range loadAddresses(d.path, 2*keptNodes) {
		if address.Addr().Is4() == (network == "udp4") {
			nodes = append(nodes, dht.NewAddr(net.UDPAddrFromAddrPort(address)))
		}
	}
	found := make(chan *net.UDPAddr, len(d.hosts))
	for _, host := range d.hosts {
		go func() {
			address, _ := d.names.resolve(network, host)
			found <- address
		}()
	}
	patience := nodeNames
	if len(nodes) != 0 {
		patience = moreNodeNames
	}
	enough, late := time.After(patience), false
	for waiting := len(d.hosts); waiting != 0 && !(late && len(nodes) != 0); {
		select {
		case address := <-found:
			waiting--
			if address != nil {
				nodes = append(nodes, dht.NewAddr(address))
			}
		case <-enough:
			late = true
		}
	}
	return nodes
}

// keep saves the nodes that answered, until the engine ends.
func (d *dhtNodes) keep(client *torrent.Client, done <-chan struct{}) {
	for wait := firstNodeSave; ; wait = nodeSave {
		select {
		case <-time.After(wait):
			d.save(client.DhtServers())
		case <-done:
			return
		}
	}
}

func (d *dhtNodes) save(servers []torrent.DhtServer) {
	var kept []netip.AddrPort
	for _, server := range servers {
		s, ok := server.(torrent.AnacrolixDhtServerWrapper)
		if !ok {
			continue
		}
		nodes := s.Nodes()
		for _, node := range nodes[:min(len(nodes), keptNodes)] {
			address := node.Addr.UDP().AddrPort()
			kept = append(kept, netip.AddrPortFrom(address.Addr().Unmap(), address.Port()))
		}
	}
	if len(kept) != 0 { // Without a connection the ones from last time are better than nothing.
		_ = saveAddresses(d.path, kept)
	}
}
