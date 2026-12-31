package engine

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"io"
	"net"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/mse"
	httpTracker "github.com/anacrolix/torrent/tracker/http"
)

// peer is another computer that has the film: as fast, as far away and as honest as a test needs it.
type peer struct {
	host     string        // Its address on this computer. Empty is 127.0.0.1.
	rate     float64       // Bytes a second.
	trip     time.Duration // The way there and back.
	stops    int64         // Stop after this many bytes. Zero never stops, negative never sends.
	lies     bool          // It sends other bytes than those of the film.
	hello    []byte        // Initial messages instead of HaveAll.
	choked   bool          // Only the allowed fast pieces may be requested.
	withdraw bool          // Take back HaveAll and reject the requests.
	observe  func([]byte)

	film   *swarm
	piece  int64
	listen net.Listener
	sent   atomic.Int64
	mu     sync.Mutex
	free   time.Time // When it is done with what it was asked for.
}

// A message on its way.
type parcel struct {
	at   time.Time
	data []byte
}

func (s *swarm) peers(t *testing.T, e *engine, peers ...*peer) {
	t.Helper()
	info, err := s.meta.UnmarshalInfo()
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range peers {
		p.film, p.piece = s, info.PieceLength
		if p.host == "" {
			p.host = "127.0.0.1"
		}
		if p.listen, err = net.Listen("tcp4", p.host+":0"); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = p.listen.Close() })
		go func() {
			for {
				c, err := p.listen.Accept()
				if err != nil {
					return
				}
				go p.serve(c)
			}
		}()
		e.t.AddPeers([]torrent.PeerInfo{{Addr: p.listen.Addr()}})
	}
}

// leave ends the peer and its connections.
func (p *peer) leave() {
	_ = p.listen.Close()
	p.mu.Lock()
	defer p.mu.Unlock()
	p.rate = 0
}

func message(id byte, body ...[]byte) []byte {
	data := append([]byte{0, 0, 0, 0, id}, bytes.Join(body, nil)...)
	binary.BigEndian.PutUint32(data, uint32(len(data)-4))
	return data
}

// deliver hands on what is sent, each at its time.
func deliver(parcels <-chan parcel, gone <-chan struct{}, do func([]byte) bool) {
	for {
		select {
		case p := <-parcels:
			time.Sleep(time.Until(p.at))
			if !do(p.data) {
				return
			}
		case <-gone:
			return
		}
	}
}

func (p *peer) serve(c net.Conn) {
	defer c.Close()
	hash := p.film.meta.HashInfoBytes()
	in, out := bufio.NewReader(c), io.Writer(c)
	if first, err := in.Peek(20); err != nil {
		return
	} else if string(first) != "\x13BitTorrent protocol" {
		hidden, _, err := mse.ReceiveHandshake(context.Background(), struct {
			io.Reader
			io.Writer
		}{in, c}, func(try func([]byte) bool) { try(hash[:]) }, mse.DefaultCryptoSelector)
		if err != nil {
			return
		}
		in, out = bufio.NewReader(hidden), hidden
	}
	if _, err := io.ReadFull(in, make([]byte, 68)); err != nil {
		return
	}
	gone := make(chan struct{})
	defer close(gone)
	coming, going := make(chan parcel, 4096), make(chan parcel, 4096)
	send := func(at time.Time, data []byte) {
		select {
		case going <- parcel{at, data}:
		case <-gone:
		}
	}
	soon := func(data []byte) { send(time.Now().Add(p.trip/2), data) }
	go deliver(going, gone, func(data []byte) bool {
		_, err := out.Write(data)
		if err != nil {
			_ = c.Close()
		}
		return err == nil
	})
	soon(slices.Concat([]byte("\x13BitTorrent protocol\x00\x00\x00\x00\x00\x00\x00\x04"), hash[:], []byte("-NL0001-abcdefghijkl"))) // Fast extension.
	if p.hello != nil {
		soon(p.hello)
	} else {
		soon(message(14)) // It has everything.
	}

	var mu sync.Mutex
	var asked [][]byte // Index, begin and length of the blocks it still has to send.
	wake := make(chan struct{}, 1)
	go func() {
		idle := true
		for {
			mu.Lock()
			if len(asked) == 0 {
				mu.Unlock()
				idle = true
				select {
				case <-wake:
					continue
				case <-gone:
					return
				}
			}
			block := asked[0]
			asked = asked[1:]
			mu.Unlock()
			begin := int64(binary.BigEndian.Uint32(block))*p.piece + int64(binary.BigEndian.Uint32(block[4:]))
			length := int64(binary.BigEndian.Uint32(block[8:]))
			if p.stops != 0 && p.sent.Load() >= p.stops {
				continue
			}
			p.mu.Lock()
			if p.rate == 0 {
				p.mu.Unlock()
				_ = c.Close()
				return
			}
			if now := time.Now(); idle && p.free.Before(now) {
				p.free = now
			}
			idle = false
			p.free = p.free.Add(time.Duration(float64(length) / p.rate * float64(time.Second)))
			done := p.free
			p.mu.Unlock()
			time.Sleep(time.Until(done))
			p.sent.Add(length)
			data := p.film.film[begin : begin+length]
			if p.lies {
				data = make([]byte, length)
			}
			send(done.Add(p.trip/2), message(7, block[:8], data))
		}
	}()
	go deliver(coming, gone, func(data []byte) bool {
		if p.observe != nil {
			p.observe(data)
		}
		switch data[0] {
		case 2: // It wants something.
			if !p.choked {
				soon(message(1))
			}
		case 6:
			if p.withdraw {
				soon(slices.Concat(message(0), message(15), message(16, data[1:])))
				return true
			}
			mu.Lock()
			asked = append(asked, data[1:])
			mu.Unlock()
			select {
			case wake <- struct{}{}:
			default:
			}
		case 8:
			mu.Lock()
			at := slices.IndexFunc(asked, func(b []byte) bool { return bytes.Equal(b, data[1:]) })
			if at >= 0 {
				asked = slices.Delete(asked, at, at+1)
			}
			mu.Unlock()
			if at >= 0 {
				soon(message(16, data[1:]))
			}
		}
		return true
	})
	for {
		var length uint32
		if err := binary.Read(in, binary.BigEndian, &length); err != nil || length > 1<<20 {
			return
		}
		data := make([]byte, length)
		if _, err := io.ReadFull(in, data); err != nil {
			return
		}
		if length > 0 {
			select {
			case coming <- parcel{time.Now().Add(p.trip / 2), data}:
			case <-gone:
				return
			}
		}
	}
}

func TestATrackerNamesAHostInsteadOfAnAddress(t *testing.T) {
	var peers httpTracker.Peers
	err := peers.UnmarshalBencode([]byte("ld2:ip9:localhost4:porti80eed2:ip9:127.0.0.14:porti81eee"))
	if err != nil {
		t.Fatal(err)
	}
	if len(peers.List) != 1 || peers.List[0].IP.String() != "127.0.0.1" || peers.List[0].Port != 81 {
		t.Fatalf("got peers %v", peers.List)
	}
}
