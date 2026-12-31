// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package netguard

import (
	"context"
	"encoding/binary"
	"io"
	"net"
	"strings"
	"syscall"
	"testing"
	"time"

	"golang.org/x/net/dns/dnsmessage"
)

func TestDialChecksTheAddressAfterTheNameChanges(t *testing.T) {
	for _, private := range [][4]byte{{127, 0, 0, 1}, {192, 168, 1, 2}} {
		t.Run(net.IP(private[:]).String(), func(t *testing.T) {
			answer := [4]byte{93, 184, 216, 34}
			resolver := &net.Resolver{PreferGo: true, Dial: func(_ context.Context, _, _ string) (net.Conn, error) {
				client, server := net.Pipe()
				go answerTestDNS(server, answer)
				return client, nil
			}}
			ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
			defer cancel()
			const name = "media.example."
			ips, err := resolver.LookupIP(ctx, "ip4", name)
			if err != nil || len(ips) != 1 || ValidateIP(ips[0], true) != nil {
				t.Fatalf("expected a public address in the first lookup: %v, %v", ips, err)
			}
			answer = private
			guard := DialControl(true)
			dialer := net.Dialer{Resolver: resolver, Control: func(network, addr string, conn syscall.RawConn) error {
				if err := guard(network, addr, conn); err != nil {
					return err
				}
				return context.Canceled // The test must stay offline even if the guard fails.
			}}
			conn, err := dialer.DialContext(ctx, "tcp4", name+":80")
			if conn != nil {
				_ = conn.Close()
			}
			if err == nil || !strings.Contains(err.Error(), "blocked private address "+net.IP(private[:]).String()) {
				t.Fatalf("expected a dial-time refusal, got %v", err)
			}
		})
	}
}

func answerTestDNS(conn net.Conn, address [4]byte) {
	defer conn.Close()
	var length [2]byte
	if _, err := io.ReadFull(conn, length[:]); err != nil {
		return
	}
	query := make([]byte, binary.BigEndian.Uint16(length[:]))
	if _, err := io.ReadFull(conn, query); err != nil {
		return
	}
	var message dnsmessage.Message
	if err := message.Unpack(query); err != nil || len(message.Questions) != 1 {
		return
	}
	message.Response = true
	message.Authoritative = true
	message.Additionals = nil
	q := message.Questions[0]
	if q.Type == dnsmessage.TypeA {
		message.Answers = []dnsmessage.Resource{{
			Header: dnsmessage.ResourceHeader{Name: q.Name, Type: q.Type, Class: q.Class},
			Body:   &dnsmessage.AResource{A: address},
		}}
	}
	wire, err := message.Pack()
	if err == nil {
		binary.BigEndian.PutUint16(length[:], uint16(len(wire)))
		_, _ = conn.Write(append(length[:], wire...))
	}
}
