package engine

import (
	"context"
	"io"
	"net"
	"testing"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/mse"
)

// keptBack lets the first write through and keeps the others, like answers that are still on their way.
type keptBack struct {
	net.Conn
	writes int
}

func (me *keptBack) Write(b []byte) (int, error) {
	if me.writes++; me.writes > 1 {
		return len(b), nil
	}
	return me.Conn.Write(b)
}

// Every answer that we wait for before the film is asked for costs the way there and back, with every peer.
func TestAnEncryptedPeerKnowsUsBeforeItAnswers(t *testing.T) {
	s := newSwarm(t, 32<<10, 32<<10)
	e := s.add(t, start(t, t.TempDir()))
	r := watchPieces(t, e, 32<<10)
	listen, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listen.Close()
	e.t.AddPeers([]torrent.PeerInfo{{Addr: listen.Addr()}})
	go func() { _, _ = r.Read(make([]byte, 1)) }()

	// We begin in the plain way, and a peer that wants encryption hangs up.
	plain, err := listen.Accept()
	if err != nil {
		t.Fatal(err)
	}
	_ = plain.SetDeadline(time.Now().Add(2 * time.Second))
	first := make([]byte, 20)
	if _, err := io.ReadFull(plain, first); err != nil || string(first) != "\x13BitTorrent protocol" {
		t.Fatalf("it began with %q, %v", first, err)
	}
	_ = plain.Close()
	c, err := listen.Accept()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	_ = c.SetDeadline(time.Now().Add(2 * time.Second))
	hash := s.meta.HashInfoBytes()
	hidden, _, err := mse.ReceiveHandshake(context.Background(), &keptBack{Conn: c},
		func(try func([]byte) bool) { try(hash[:]) }, mse.DefaultCryptoSelector)
	if err != nil {
		t.Fatal(err)
	}
	ours := make([]byte, 68)
	if _, err := io.ReadFull(hidden, ours); err != nil {
		t.Fatalf("our handshake waits for the answer to the encryption: %v", err)
	}
	if string(ours[:20]) != "\x13BitTorrent protocol" || string(ours[28:48]) != string(hash[:]) {
		t.Fatalf("got %q instead of our handshake", ours)
	}
}
