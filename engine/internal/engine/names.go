package engine

import (
	"context"
	"encoding/json"
	"net"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	freshName  = 10 * time.Minute    // Then it is looked up again, while the old address is used.
	oldName    = 30 * 24 * time.Hour // Then the old address is forgotten.
	maxNames   = 200                 // Any torrent can name trackers.
	lookupTime = 15 * time.Second
	saveNames  = 2 * time.Second
	// How long the address of another network waits for the one of this network.
	moveTime = 2 * time.Second
)

// names remembers where trackers and the first nodes of the DHT are, also after the engine ended. To look
// that up can take more than a second, and the first peers wait for it.
type names struct {
	path string
	look func(ctx context.Context, network, host string) ([]netip.Addr, error)
	// here is the address of this computer on the way out. It is another one after a change of the network or a VPN.
	here func() netip.Addr

	mu      sync.Mutex
	places  map[string]place         // By network and host.
	lookups map[string]chan struct{} // Closed when it is over.
	saving  *time.Timer
	ctx     context.Context
	cancel  context.CancelFunc
	work    sync.WaitGroup
}

type place struct {
	Address netip.Addr `json:"address"`
	Seen    time.Time  `json:"seen"`
	// Where this computer was. It is not written down.
	from netip.Addr
}

func newNames(path string) *names {
	ctx, cancel := context.WithCancel(context.Background())
	n := &names{ctx: ctx, cancel: cancel,
		path: path, look: net.DefaultResolver.LookupNetIP, here: wayOut,
		places: make(map[string]place), lookups: make(map[string]chan struct{}),
	}
	saved := make(map[string]place)
	if data, err := os.ReadFile(path); err != nil || json.Unmarshal(data, &saved) != nil {
		return n
	}
	for name, p := range saved {
		if p.Address.IsValid() && time.Since(p.Seen) < oldName {
			n.places[name] = p
		}
	}
	return n
}

// wayOut asks the system which address a packet to the internet would leave from. None is sent.
func wayOut() netip.Addr {
	for _, far := range []string{"192.0.2.1:9", "[2001:db8::1]:9"} {
		way, err := net.Dial("udp", far)
		if err != nil {
			continue
		}
		from, isUDP := way.LocalAddr().(*net.UDPAddr)
		_ = way.Close()
		if isUDP {
			return from.AddrPort().Addr().Unmap().WithZone("")
		}
	}
	return netip.Addr{}
}

// resolve does what net.ResolveUDPAddr does. The network is udp4 or udp6.
func (n *names) resolve(network, address string) (*net.UDPAddr, error) {
	host, service, err := net.SplitHostPort(address)
	if err != nil {
		return nil, err
	}
	port, err := strconv.ParseUint(service, 10, 16)
	if _, noIP := netip.ParseAddr(host); err != nil || noIP == nil {
		return net.ResolveUDPAddr(network, address)
	}
	ip := n.find(strings.Replace(network, "udp", "ip", 1), strings.ToLower(host))
	if !ip.IsValid() {
		return nil, &net.DNSError{Err: "no such host", Name: host, IsNotFound: true}
	}
	return net.UDPAddrFromAddrPort(netip.AddrPortFrom(ip, uint16(port))), nil
}

func (n *names) find(network, host string) netip.Addr {
	name := network + " " + host
	here := n.here()
	n.mu.Lock()
	if n.ctx.Err() != nil {
		n.mu.Unlock()
		return netip.Addr{}
	}
	known, lookup := n.places[name], n.lookups[name]
	hasMoved := here.IsValid() && here != known.from
	if lookup == nil && (hasMoved || time.Since(known.Seen) > freshName) {
		lookup = make(chan struct{})
		n.lookups[name] = lookup
		n.work.Go(func() { n.lookUp(network, host, here, lookup) })
	}
	n.mu.Unlock()
	switch {
	case !known.Address.IsValid():
		<-lookup
	case hasMoved && known.from.IsValid():
		// Another network can have another answer, and the old one may lead nowhere.
		select {
		case <-lookup:
		case <-time.After(moveTime):
		}
	default:
		return known.Address
	}
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.places[name].Address
}

func (n *names) lookUp(network, host string, from netip.Addr, done chan struct{}) {
	ctx, cancel := context.WithTimeout(n.ctx, lookupTime)
	defer cancel()
	found, err := n.look(ctx, network, host)
	name := network + " " + host
	n.mu.Lock()
	defer n.mu.Unlock()
	delete(n.lookups, name)
	defer close(done)
	if err != nil || len(found) == 0 || n.ctx.Err() != nil {
		// Whatever we knew is the best we have. Nobody waits for this network again, but the next one looks.
		if known, ok := n.places[name]; ok {
			known.from = from
			if due := time.Now().Add(-freshName); known.Seen.After(due) {
				known.Seen = due
			}
			n.places[name] = known
		}
		return
	}
	n.places[name] = place{found[0].Unmap(), time.Now(), from}
	if len(n.places) > maxNames {
		n.forgetOne()
	}
	if n.saving == nil {
		n.saving = time.AfterFunc(saveNames, n.save)
	}
}

func (n *names) forgetOne() {
	oldest := ""
	for name, p := range n.places {
		if oldest == "" || p.Seen.Before(n.places[oldest].Seen) {
			oldest = name
		}
	}
	delete(n.places, oldest)
}

func (n *names) close() {
	n.mu.Lock()
	n.cancel()
	n.mu.Unlock()
	n.work.Wait()
	n.save()
}

func (n *names) save() {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.saving == nil {
		return
	}
	n.saving.Stop()
	n.saving = nil
	data, err := json.Marshal(n.places)
	if err == nil {
		_ = replaceFile(n.path, data) // Without the file the names are looked up again.
	}
}
