package noir

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

// settingsMap has only what lazyEngines reads.
type settingsMap struct {
	types.SettingsStore
	mu     sync.Mutex
	values map[string]any
}

func (s *settingsMap) Get(name string) any {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.values[name]
}

func (s *settingsMap) set(name string, value any) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.values[name] = value
}

func newTestEngines(t *testing.T, cacheSize any) (*lazyEngines, *settingsMap) {
	t.Helper()
	store := &settingsMap{values: map[string]any{"cacheSize": cacheSize}}
	config := Config{Token: testToken, Origin: testOrigin, Data: t.TempDir(), alone: true}.engine(0)
	engines := newLazyEngines(config, store)
	t.Cleanup(func() { _ = engines.Close() })
	return engines, store
}

func startTestEngine(l *lazyEngines) (types.EngineManager, error) {
	engines, err := l.acquire()
	if err == nil {
		l.release()
	}
	return engines, err
}

func startTestSnapshot(l *lazyEngines) types.EngineManager {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.engine
}

func TestNumber(t *testing.T) {
	engines, store := newTestEngines(t, nil)
	for _, c := range []struct {
		value any
		none  int64
		want  int64
	}{
		{nil, -1, -1}, {"5", -1, -1}, {float64(0), -1, 0}, {float64(10737418240), -1, 10737418240},
		{float64(-7), 0, 0}, {-7, 0, 0}, {int64(8), 0, 8},
	} {
		store.set("n", c.value)
		if got := engines.number("n", c.none); got != c.want {
			t.Errorf("%v (%T) is %d, want %d", c.value, c.value, got, c.want)
		}
	}
}

func TestLowerLimitCountsWithoutATorrent(t *testing.T) {
	engines, store := newTestEngines(t, nil)
	film := filepath.Join(engines.config.CacheRoot, strings.ToLower(testHash))
	if err := os.MkdirAll(film, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(film, "film.mkv"), make([]byte, 1<<20), 0o600); err != nil {
		t.Fatal(err)
	}
	go engines.keepTidy(5 * time.Millisecond)
	time.Sleep(100 * time.Millisecond)
	if _, err := os.Stat(film); err != nil {
		t.Fatal("the film is gone without a limit")
	}
	store.set("cacheSize", float64(1000))
	for deadline := time.Now().Add(5 * time.Second); ; time.Sleep(5 * time.Millisecond) {
		if _, err := os.Stat(film); os.IsNotExist(err) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the film is still there although the limit is lower")
		}
	}
	if startTestSnapshot(engines) != nil {
		t.Error("BitTorrent was started to clean up")
	}
}

func TestNoCacheStaysInMemory(t *testing.T) {
	engines, store := newTestEngines(t, float64(0))
	first, err := startTestEngine(engines)
	if err != nil {
		t.Fatal(err)
	}
	if !engines.inMemory {
		t.Fatal("somebody who wants no cache gets one on the disk")
	}
	if _, err := engines.EnsureEngine(testHash, types.AddOptions{}); err != nil {
		t.Fatal(err)
	}

	// The torrent goes on as it began, and the next one follows the setting.
	store.set("cacheSize", float64(1<<30))
	if again, err := startTestEngine(engines); err != nil || again != first {
		t.Fatalf("a torrent was cut off by a setting (%v)", err)
	}
	if err := engines.RemoveEngine(testHash); err != nil {
		t.Fatal(err)
	}
	if next, err := startTestEngine(engines); err != nil || next == first || engines.inMemory {
		t.Fatalf("the cache is still in memory (%v)", err)
	}
}

func TestNoDiskCacheClearsOldFilesDuringPlayback(t *testing.T) {
	engines, _ := newTestEngines(t, float64(0))
	film := filepath.Join(engines.config.CacheRoot, strings.ToLower(testHash))
	if err := os.MkdirAll(film, 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := engines.EnsureEngine(testHash, types.AddOptions{}); err != nil {
		t.Fatal(err)
	}
	go engines.keepTidy(5 * time.Millisecond)
	for deadline := time.Now().Add(time.Second); ; time.Sleep(5 * time.Millisecond) {
		if _, err := os.Stat(film); os.IsNotExist(err) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the old disk cache survived")
		}
	}
	if _, ok := engines.GetEngine(testHash); !ok {
		t.Error("clearing the disk cache interrupted the torrent using memory")
	}
}

type openingTorrent struct {
	types.EngineManager
	opening, finish chan struct{}
	closed          chan struct{}
}

func (m openingTorrent) EnsureEngine(hash string, _ types.AddOptions) (types.Engine, error) {
	if hash == testHash {
		close(m.opening)
		<-m.finish
	}
	return nil, nil
}

func (m openingTorrent) ListEngines() []string { return []string{"playing"} }

func (m openingTorrent) Close() error {
	close(m.closed)
	return nil
}

func TestShutdownWaitsForATorrentToOpen(t *testing.T) {
	engines, _ := newTestEngines(t, nil)
	m := openingTorrent{opening: make(chan struct{}), finish: make(chan struct{}), closed: make(chan struct{})}
	engines.engine = m
	opened := make(chan error, 1)
	go func() { _, err := engines.EnsureEngine(testHash, types.AddOptions{}); opened <- err }()
	<-m.opening
	shutdown := make(chan error, 1)
	go func() { shutdown <- engines.Close() }()
	select {
	case <-m.closed:
		t.Error("the engine closed while it was still opening a torrent")
	case <-time.After(25 * time.Millisecond):
	}
	close(m.finish)
	if err := <-opened; err != nil {
		t.Error(err)
	}
	if err := <-shutdown; err != nil {
		t.Error(err)
	}
}

func TestViewerCanJumpWhileAnotherTorrentOpensAfterACacheChange(t *testing.T) {
	engines, store := newTestEngines(t, nil)
	m := openingTorrent{opening: make(chan struct{}), finish: make(chan struct{}), closed: make(chan struct{})}
	engines.engine = m
	store.set("cacheSize", 0)
	opened := make(chan struct{})
	go func() { _, _ = engines.EnsureEngine(testHash, types.AddOptions{}); close(opened) }()
	defer func() { close(m.finish); <-opened }()
	<-m.opening
	jumped := make(chan error, 1)
	go func() { _, err := engines.EnsureEngine("playing", types.AddOptions{}); jumped <- err }()
	select {
	case err := <-jumped:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(time.Second):
		t.Error("the jump waited for another torrent")
	}
}

func TestViewerCanJumpWhileTheDiskCacheIsTidied(t *testing.T) {
	engines, store := newTestEngines(t, 0)
	engines.inMemory = true
	engines.engine = openingTorrent{closed: make(chan struct{})}
	tidying, finish, tidied := make(chan struct{}), make(chan struct{}), make(chan struct{})
	go func() {
		defer close(tidied)
		engines.tidyDisk(0, func(string, int64) { close(tidying); <-finish })
	}()
	defer func() { close(finish); <-tidied }()
	<-tidying
	store.set("cacheSize", 1<<30)
	jumped := make(chan error, 1)
	go func() { _, err := engines.EnsureEngine("playing", types.AddOptions{}); jumped <- err }()
	select {
	case err := <-jumped:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(time.Second):
		t.Error("the jump waited for disk cleanup")
	}
}

type readingStats struct {
	openingTorrent
}

func (m readingStats) AllStats() map[string]*types.Stats {
	close(m.opening)
	<-m.finish
	return nil
}

func TestShutdownWaitsForAViewerReadingStats(t *testing.T) {
	engines, _ := newTestEngines(t, nil)
	m := readingStats{openingTorrent{opening: make(chan struct{}), finish: make(chan struct{}), closed: make(chan struct{})}}
	engines.engine = m
	done := make(chan struct{})
	go func() { engines.AllStats(); close(done) }()
	<-m.opening
	closed := make(chan error, 1)
	go func() { closed <- engines.Close() }()
	select {
	case <-m.closed:
		t.Error("the manager closed while a viewer was reading statistics")
	case <-time.After(25 * time.Millisecond):
	}
	close(m.finish)
	<-done
	if err := <-closed; err != nil {
		t.Error(err)
	}
}
