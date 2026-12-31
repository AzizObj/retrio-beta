package engine

import (
	"bytes"
	"io"
	"math/rand/v2"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/bencode"
	"github.com/anacrolix/torrent/metainfo"
	"golang.org/x/time/rate"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

// swarm is a film of random bytes and the computers that share it.
type swarm struct {
	dir  string
	film []byte
	meta *metainfo.MetaInfo
}

func newSwarm(t *testing.T, pieceLength int64, size int) *swarm {
	t.Helper()
	s := &swarm{dir: t.TempDir(), film: make([]byte, size)}
	_, _ = rand.NewChaCha8([32]byte{7}).Read(s.film)
	path := filepath.Join(s.dir, "film.mkv")
	if err := os.WriteFile(path, s.film, 0o600); err != nil {
		t.Fatal(err)
	}
	info := metainfo.Info{PieceLength: pieceLength}
	if err := info.BuildFromFilePath(path); err != nil {
		t.Fatal(err)
	}
	encoded, err := bencode.Marshal(info)
	if err != nil {
		t.Fatal(err)
	}
	s.meta = &metainfo.MetaInfo{InfoBytes: encoded}
	return s
}

func (s *swarm) infoHash() string {
	return s.meta.HashInfoBytes().HexString()
}

// share starts a computer that sends the film with the given speed. Zero is no limit.
func (s *swarm) share(t *testing.T, bytesPerSecond int) *torrent.Client {
	t.Helper()
	config := torrent.NewDefaultClientConfig()
	config.DataDir = s.dir
	config.Seed = true
	config.NoDHT = true
	config.DisableTrackers = true
	config.DisableIPv6 = true
	config.DisableUTP = true
	config.NoDefaultPortForwarding = true
	config.ListenPort = 0
	config.ListenHost = func(string) string { return "127.0.0.1" }
	if bytesPerSecond > 0 {
		config.UploadRateLimiter = rate.NewLimiter(rate.Limit(bytesPerSecond), 1<<17)
	}
	client, err := torrent.NewClient(config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { client.Close() })
	shared, err := client.AddTorrent(s.meta)
	if err != nil {
		t.Fatal(err)
	}
	if err := shared.VerifyDataContext(t.Context()); err != nil {
		t.Fatal(err)
	}
	return client
}

// start starts an engine with its cache in dir.
func start(t *testing.T, dir string) *manager {
	t.Helper()
	config := newJanitorTestCfg(t)
	config.CacheRoot = dir
	engines, err := New(config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = engines.Close() })
	return engines.(*manager)
}

// add gives the film to an engine, with the computers it can get it from.
func (s *swarm) add(t *testing.T, m *manager, peers ...*torrent.Client) *engine {
	t.Helper()
	var file bytes.Buffer
	if err := s.meta.Write(&file); err != nil {
		t.Fatal(err)
	}
	added, err := m.EnsureEngine(s.infoHash(), types.AddOptions{MetaInfo: file.Bytes()})
	if err != nil {
		t.Fatal(err)
	}
	e := added.(*engine)
	<-e.t.GotInfo()
	for _, peer := range peers {
		e.t.AddClientPeer(peer)
	}
	return e
}

// watch opens the film like a player does. A read that never ends fails.
func (e *engine) watch(t *testing.T) io.ReadSeekCloser {
	t.Helper()
	r, _, err := e.NewReader(0)
	if err != nil {
		t.Fatal(err)
	}
	timer := time.AfterFunc(time.Minute, func() { _ = r.Close() })
	t.Cleanup(func() {
		timer.Stop()
		_ = r.Close()
	})
	return r
}

// expect reads a part of the film and compares it with the one that was shared.
func (s *swarm) expect(t *testing.T, r io.ReadSeeker, offset, length int) {
	t.Helper()
	if _, err := r.Seek(int64(offset), io.SeekStart); err != nil {
		t.Fatal(err)
	}
	got := make([]byte, length)
	if _, err := io.ReadFull(r, got); err != nil {
		t.Fatalf("reading %d bytes at %d: %v", length, offset, err)
	}
	if !bytes.Equal(got, s.film[offset:offset+length]) {
		t.Fatalf("the bytes at %d are not those of the film", offset)
	}
}
