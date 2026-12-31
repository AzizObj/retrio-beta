// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

// Package netguard provides SSRF protection primitives shared across the
// outbound-fetch paths (proxy, /create blob, ftpstream HTTP). It exposes both a
// URL/host pre-flight check and a dialer Control hook that re-validates the
// post-resolution IP at connect time, closing the classic validate-then-dial
// DNS-rebinding TOCTOU gap (the dialer's own resolution is the one actually used).
package netguard

import (
	"bytes"
	"errors"
	"fmt"
	"net"
	"syscall"
)

// privateRanges are the loopback, RFC 1918, CGNAT, link-local, and ULA networks
// that an SSRF guard blocks when private addresses are disallowed.
var privateRanges = func() []*net.IPNet {
	cidrs := []string{
		"0.0.0.0/8",      // "this host" / unspecified
		"10.0.0.0/8",     // RFC 1918
		"100.64.0.0/10",  // RFC 6598 CGNAT
		"127.0.0.0/8",    // loopback
		"169.254.0.0/16", // link-local
		"172.16.0.0/12",  // RFC 1918
		"192.0.0.0/24",   // RFC 6890, for routers
		"192.168.0.0/16", // RFC 1918
		"240.0.0.0/4",    // reserved
		"::1/128",        // IPv6 loopback
		"64:ff9b:1::/48", // RFC 8215, translators of the own network
		"2001::/32",      // Teredo
		"fc00::/7",       // IPv6 ULA
		"fe80::/10",      // IPv6 link-local
		"fec0::/10",      // IPv6 site-local, deprecated
		"::/128",         // IPv6 unspecified
	}
	nets := make([]*net.IPNet, 0, len(cidrs))
	for _, c := range cidrs {
		_, n, err := net.ParseCIDR(c)
		if err != nil {
			panic(err)
		}
		nets = append(nets, n)
	}
	return nets
}()

// carried returns the IPv4 address a packet for ip ends up at, when ip only carries one: IPv4-mapped,
// IPv4-compatible, 6to4 (RFC 3056) or NAT64 (RFC 6052). Otherwise it returns ip. The ranges can't be
// closed as a whole: with NAT64, every IPv4 site has such an address.
func carried(ip net.IP) net.IP {
	if ip4 := ip.To4(); ip4 != nil {
		return ip4
	}
	if len(ip) != net.IPv6len {
		return ip
	}
	var inside net.IP
	switch prefix := ip[:12]; {
	case bytes.Equal(prefix, []byte{0x00, 0x64, 0xff, 0x9b, 0, 0, 0, 0, 0, 0, 0, 0}):
		inside = ip[12:]
	case bytes.Equal(prefix, make([]byte, 12)) && !ip.IsLoopback() && !ip.IsUnspecified():
		inside = ip[12:]
	case ip[0] == 0x20 && ip[1] == 0x02:
		inside = ip[2:6]
	default:
		return ip
	}
	return net.IPv4(inside[0], inside[1], inside[2], inside[3]).To4()
}

// IsPrivate reports whether ip is loopback, RFC 1918, CGNAT, link-local, or ULA.
func IsPrivate(ip net.IP) bool {
	if ip == nil {
		return false
	}
	ip = carried(ip)
	for _, r := range privateRanges {
		if r.Contains(ip) {
			return true
		}
	}
	return false
}

// metadataIPs are well-known cloud-metadata endpoints, always blocked.
var metadataIPs = []net.IP{
	net.ParseIP("169.254.169.254"), // AWS/GCP/Azure/OpenStack IMDS
	net.ParseIP("169.254.170.2"),   // AWS ECS task metadata
	net.ParseIP("100.100.100.200"), // Alibaba Cloud
	net.ParseIP("fd00:ec2::254"),   // AWS IMDS over IPv6
}

// IsCloudMetadata reports whether ip is a well-known cloud-metadata endpoint
// (including IPv6 forms that carry it).
func IsCloudMetadata(ip net.IP) bool {
	if ip == nil {
		return false
	}
	ip = carried(ip)
	for _, m := range metadataIPs {
		if m.Equal(ip) {
			return true
		}
	}
	return false
}

// isNonUnicast reports unspecified, multicast, or IPv4 broadcast addresses.
func isNonUnicast(ip net.IP) bool {
	ip = carried(ip)
	if ip.IsUnspecified() || ip.IsMulticast() {
		return true
	}
	if ip4 := ip.To4(); ip4 != nil && ip4.Equal(net.IPv4bcast) {
		return true
	}
	return false
}

// ValidateIP rejects an IP that an outbound fetch must not reach. Cloud-metadata
// addresses are always blocked; private/loopback ranges and
// unspecified/multicast/broadcast addresses are blocked only when blockPrivate
// is set (callers exposed to untrusted clients).
func ValidateIP(ip net.IP, blockPrivate bool) error {
	if ip.To16() == nil {
		return errors.New("invalid IP address")
	}
	if IsCloudMetadata(ip) {
		return fmt.Errorf("blocked cloud-metadata address %s", ip)
	}
	if blockPrivate && (IsPrivate(ip) || isNonUnicast(ip)) {
		return fmt.Errorf("blocked private address %s", ip)
	}
	return nil
}

// DialControl returns a value for net.Dialer.Control that validates the actual
// resolved IP about to be dialed. Because the dialer invokes this after its own
// DNS resolution and once per candidate address, it forecloses DNS-rebinding:
// the IP checked here is the IP connected to. Returning an error aborts that
// connection attempt.
func DialControl(blockPrivate bool) func(network, address string, c syscall.RawConn) error {
	return func(_, address string, _ syscall.RawConn) error {
		host, _, err := net.SplitHostPort(address)
		if err != nil {
			return fmt.Errorf("netguard: cannot parse dial address %q: %w", address, err)
		}
		ip := net.ParseIP(host)
		if ip == nil {
			return fmt.Errorf("netguard: dial address %q is not a resolved IP", address)
		}
		return ValidateIP(ip, blockPrivate)
	}
}
