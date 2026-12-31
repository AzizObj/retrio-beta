package engine

import (
	"net/netip"
	"os"
	"strings"
)

// loadAddresses reads a file with one address on every line. A damaged line is left out.
func loadAddresses(path string, most int) (addresses []netip.AddrPort) {
	text, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	for line := range strings.Lines(string(text)) {
		if address, err := netip.ParseAddrPort(strings.TrimSpace(line)); err == nil && len(addresses) < most {
			addresses = append(addresses, address)
		}
	}
	return addresses
}

func saveAddresses(path string, addresses []netip.AddrPort) error {
	var text strings.Builder
	for _, address := range addresses {
		text.WriteString(address.String() + "\n")
	}
	return replaceFile(path, []byte(text.String()))
}

// replaceFile leaves the old file as it was if the engine ends in the middle of writing the new one.
func replaceFile(path string, data []byte) error {
	next := path + ".new"
	if err := os.WriteFile(next, data, 0o600); err != nil {
		return err
	}
	if err := os.Rename(next, path); err != nil {
		_ = os.Remove(next)
		return err
	}
	return nil
}
