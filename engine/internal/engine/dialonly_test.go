package engine

import (
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/anacrolix/dht/v2"
	"github.com/anacrolix/dht/v2/krpc"
	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/bencode"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

// Some trackers refuse who has no port, so they hear of one. But nobody can connect to it.
func TestNobodyCanConnect(t *testing.T) {
	t.Parallel()
	ports := make(chan string, 10)
	tracker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ports <- r.FormValue("port")
		_, _ = io.WriteString(w, "d8:intervali60e5:peers0:e")
	}))
	defer tracker.Close()
	em, err := New(types.Config{CacheRoot: t.TempDir(), DialOnly: true, Alone: true, DisableWebtorrent: true})
	if err != nil {
		t.Fatal(err)
	}
	defer em.Close()
	_, err = em.EnsureEngine("0123456789abcdef0123456789abcdef01234567", types.AddOptions{Trackers: []string{tracker.URL}})
	if err != nil {
		t.Fatal(err)
	}
	for _, l := range em.(*manager).client.Listeners() {
		if _, ok := l.Addr().(*net.UDPAddr); !ok {
			t.Errorf("%v listens", l.Addr())
		}
	}
	select {
	case port := <-ports:
		if port == "" || port == "0" {
			t.Errorf("the tracker heard of port %q", port)
		}
		if c, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", port), time.Second); err == nil {
			_ = c.Close()
			t.Error("somebody connected")
		}
	case <-time.After(10 * time.Second):
		t.Error("the tracker heard nothing")
	}
}

// The DHT is a public list of who has what. This computer asks it, but it doesn't take part.
func TestTheDHTOnlyGetsQuestions(t *testing.T) {
	t.Parallel()
	for _, accept := range []bool{false, true} {
		config := torrent.NewDefaultClientConfig()
		config.DataDir = t.TempDir()
		config.NoDefaultPortForwarding = true
		config.DisableIPv6 = true
		config.ListenPort = 0
		config.ListenHost = torrent.LoopbackListenHost
		config.DhtStartingNodes = func(string) dht.StartingNodesGetter {
			return func() ([]dht.Addr, error) { return nil, nil }
		}
		config.AcceptPeerConnections = accept
		client, err := torrent.NewClient(config)
		if err != nil {
			t.Fatal(err)
		}
		defer client.Close()
		c, err := net.Dial("udp4", client.DhtServers()[0].Addr().String())
		if err != nil {
			t.Fatal(err)
		}
		defer c.Close()
		_, _ = c.Write([]byte("d1:ad2:id20:abcdefghij0123456789e1:q4:ping1:t2:aa1:y1:qe"))
		_ = c.SetReadDeadline(time.Now().Add(2 * time.Second))
		// It may ask whoever asked it something of its own, and that is no answer.
		answered := false
		for b := make([]byte, 1000); !answered; {
			n, err := c.Read(b)
			if err != nil {
				break
			}
			var message krpc.Msg
			if err := bencode.Unmarshal(b[:n], &message); err != nil {
				t.Fatalf("%q: %v", b[:n], err)
			}
			answered = message.Y != krpc.YQuery
		}
		if answered != accept {
			t.Errorf("accepting %v, answered %v", accept, answered)
		}
	}
}
