package noir

import (
	"context"
	"net"
	"syscall"
)

const soExclusiveAddrUse = ^syscall.SO_REUSEADDR // SO_EXCLUSIVEADDRUSE in winsock2.h.

// listen opens a port for this computer only. Windows lets two programs have the same port, one on
// 127.0.0.1 and one on all addresses, and the first would get the requests of the other. So a port in
// use is left alone, and nobody can join ours later.
func listen(port int) (net.Listener, error) {
	if port != 0 && !unused(port) {
		port = 0
	}
	config := net.ListenConfig{Control: func(_, _ string, socket syscall.RawConn) error {
		var failed error
		err := socket.Control(func(handle uintptr) { failed = exclusive(syscall.Handle(handle)) })
		if err != nil {
			return err
		}
		return failed
	}}
	address := net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: port}
	listener, err := config.Listen(context.Background(), "tcp4", address.String())
	if err != nil && port != 0 {
		return listen(0)
	}
	return listener, err
}

func exclusive(socket syscall.Handle) error {
	return syscall.SetsockoptInt(socket, syscall.SOL_SOCKET, soExclusiveAddrUse, 1)
}

// unused reports whether nobody has the port on any address. The socket never listens, so the firewall
// has nothing to ask about.
func unused(port int) bool {
	socket, err := syscall.Socket(syscall.AF_INET, syscall.SOCK_STREAM, syscall.IPPROTO_TCP)
	if err != nil {
		return false
	}
	defer syscall.Closesocket(socket)
	return exclusive(socket) == nil && syscall.Bind(socket, &syscall.SockaddrInet4{Port: port}) == nil
}
