//go:build !windows

package noir

import "net"

// listen opens a port for this computer only.
func listen(port int) (net.Listener, error) {
	address := net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: port}
	listener, err := net.Listen("tcp4", address.String())
	if err != nil && port != 0 {
		return listen(0)
	}
	return listener, err
}
