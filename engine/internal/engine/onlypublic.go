package engine

import (
	"errors"
	"net"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/iplist"

	"github.com/rivulet-kodi/rivulet-engine/internal/netguard"
)

var errNotPublic = errors.New("the address is not on the internet")

// onlyPublic keeps strangers from sending the engine to the router or another device at home. Anybody
// can make a torrent, and a torrent says which trackers and web servers to ask. Those and other peers
// name the peers.
func onlyPublic(cc *torrent.ClientConfig) {
	// The dialer asks after it has looked up the name, so a name can't hide the address.
	dialer := &net.Dialer{Timeout: 15 * time.Second, Control: netguard.DialControl(true)}
	cc.TrackerDialContext = dialer.DialContext
	cc.HTTPDialContext = dialer.DialContext
	cc.TrackerListenPacket = func(network, address string) (net.PacketConn, error) {
		conn, err := net.ListenPacket(network, address)
		if err != nil {
			return nil, err
		}
		return publicPacketConn{conn}, nil
	}
	cc.ListenPacket = cc.TrackerListenPacket
	cc.IPBlocklist = notPublic{}
	// Few torrents have web servers, and the engine would fetch whatever address they name.
	cc.DisableWebseeds = true
}

// notPublic is the list of peers and DHT nodes to stay away from.
type notPublic struct{}

func (notPublic) Lookup(ip net.IP) (iplist.Range, bool) {
	if netguard.ValidateIP(ip, true) == nil {
		return iplist.Range{}, false
	}
	return iplist.Range{First: ip, Last: ip, Description: errNotPublic.Error()}, true
}

func (notPublic) NumRanges() int { return 1 }

// publicPacketConn sends to public addresses only.
type publicPacketConn struct{ net.PacketConn }

func (c publicPacketConn) WriteTo(data []byte, to net.Addr) (int, error) {
	if address, ok := to.(*net.UDPAddr); !ok || address == nil || netguard.ValidateIP(address.IP, true) != nil {
		return 0, errNotPublic
	}
	return c.PacketConn.WriteTo(data, to)
}
