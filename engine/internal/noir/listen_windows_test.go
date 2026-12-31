package noir

import (
	"syscall"
	"testing"
)

// Another program can have the port on all addresses. Here it doesn't listen, or the firewall of Windows
// would ask the user about this test.
func TestRunLeavesAPortOfAllAddressesAlone(t *testing.T) {
	socket, err := syscall.Socket(syscall.AF_INET, syscall.SOCK_STREAM, syscall.IPPROTO_TCP)
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.Closesocket(socket)
	if err := syscall.Bind(socket, &syscall.SockaddrInet4{}); err != nil {
		t.Fatal(err)
	}
	address, err := syscall.Getsockname(socket)
	if err != nil {
		t.Fatal(err)
	}
	expectAnotherPort(t, address.(*syscall.SockaddrInet4).Port)
}
