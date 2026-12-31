package engine

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

const (
	oldest = "08ada5a7a6183aae1e09d831df6748d566095a10"
	older  = "18ada5a7a6183aae1e09d831df6748d566095a10"
	newest = "28ada5a7a6183aae1e09d831df6748d566095a10"

	mebibyte = 1 << 20
)

// keep puts a torrent of an earlier session into the cache.
func keep(t *testing.T, cache, infoHash string, size int, age time.Duration) {
	t.Helper()
	dir := filepath.Join(cache, infoHash)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "film.mkv"), make([]byte, size), 0o600); err != nil {
		t.Fatal(err)
	}
	used := time.Now().Add(-age)
	if err := os.Chtimes(dir, used, used); err != nil {
		t.Fatal(err)
	}
}

func exists(parts ...string) bool {
	_, err := os.Lstat(filepath.Join(parts...))
	return err == nil
}

// leave pretends that nobody used the torrent for a while.
func (e *engine) leave(d time.Duration) {
	e.mu.Lock()
	e.lastAccess = time.Now().Add(-d)
	e.mu.Unlock()
}

func TestCacheDeletesTheOldestFirst(t *testing.T) {
	cache := t.TempDir()
	keep(t, cache, older, 2*mebibyte, 2*time.Hour)
	keep(t, cache, newest, 2*mebibyte, time.Hour)
	keep(t, cache, oldest, 2*mebibyte, 3*time.Hour)

	TidyCache(cache, 6*mebibyte)
	if !exists(cache, oldest) {
		t.Fatal("a cache within its limit lost a torrent")
	}
	TidyCache(cache, 5*mebibyte)
	if exists(cache, oldest) || !exists(cache, older) {
		t.Fatal("not the oldest torrent was deleted")
	}
	TidyCache(cache, mebibyte)
	if exists(cache, older) || exists(cache, newest) {
		t.Fatal("the cache is still larger than its limit")
	}
}

func TestCacheWithoutLimit(t *testing.T) {
	cache := t.TempDir()
	keep(t, cache, oldest, mebibyte, time.Hour)
	TidyCache(cache, -1)
	if !exists(cache, oldest) {
		t.Fatal("a cache without a limit lost a torrent")
	}
	TidyCache(cache, 0)
	if exists(cache, oldest) {
		t.Fatal("somebody who wants no cache still has one")
	}
}

func TestCacheTouchesNothingElse(t *testing.T) {
	cache, outside := t.TempDir(), t.TempDir()
	keep(t, outside, "films", mebibyte, time.Hour)
	names := []string{"films", oldest[1:], "Z" + oldest[1:], "hls"}
	for _, name := range names {
		keep(t, cache, name, mebibyte, time.Hour)
	}
	if err := os.WriteFile(filepath.Join(cache, older), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	// Another folder with the name of a torrent.
	link := filepath.Join(cache, newest)
	if runtime.GOOS == "windows" {
		if out, err := exec.Command("cmd", "/c", "mklink", "/J", link, outside).CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
	} else if err := os.Symlink(outside, link); err != nil {
		t.Fatal(err)
	}

	TidyCache(cache, 0)
	for _, name := range append(names, older, newest) {
		if !exists(cache, name) {
			t.Errorf("%s was deleted", name)
		}
	}
	if !exists(outside, "films", "film.mkv") {
		t.Error("a file outside the cache was deleted")
	}
}

func TestExcessBytes(t *testing.T) {
	const plenty = 10 * spareSpace
	for _, c := range []struct {
		name                    string
		size, limit, room, want int64
	}{
		{"within the limit", 5, 10, plenty, -5},
		{"over the limit", 15, 10, plenty, 5},
		{"full disk", 5, 10, -7, 7},
		{"full disk and over the limit", 25, 10, -7, 15},
		{"full disk without a limit", 5, -1, -7, 7},
	} {
		if got := excessBytes(c.size, c.limit, c.room); got != c.want {
			t.Errorf("%s: %d, want %d", c.name, got, c.want)
		}
	}
	if excessBytes(1<<40, -1, plenty) > 0 {
		t.Error("a cache without a limit on an empty disk has to lose something")
	}
}

func TestFilmInUseStaysWhateverTheLimit(t *testing.T) {
	s := newSwarm(t, 256<<10, 4*mebibyte)
	m := start(t, t.TempDir())
	e := s.add(t, m, s.share(t, 0))
	r := e.watch(t)
	s.expect(t, r, 0, len(s.film))

	e.leave(time.Hour)
	m.evictIdle(5 * time.Minute)
	m.evict(0)
	s.expect(t, r, mebibyte, mebibyte)
	if len(m.loaded()) != 1 {
		t.Fatal("a film somebody watches was unloaded")
	}

	_ = r.Close()
	m.evict(0)
	if len(m.loaded()) != 1 {
		t.Fatal("the film went as soon as the player closed it")
	}
	e.leave(time.Hour)
	m.evict(0)
	if len(m.loaded()) != 0 || exists(m.cfg.CacheRoot, s.infoHash()) {
		t.Fatal("the film is still there although nobody uses it")
	}
}

// Somebody stops a film, and goes on with it after the torrent was unloaded and after the engine was
// started again. There is nobody to get it from by then.
func TestFilmGoesOnFromTheCache(t *testing.T) {
	s := newSwarm(t, 256<<10, 12*mebibyte)
	cache := t.TempDir()
	m := start(t, cache)
	e := s.add(t, m, s.share(t, 0))
	r := e.watch(t)
	s.expect(t, r, 0, 2*mebibyte)
	s.expect(t, r, 7*mebibyte, mebibyte)
	_ = r.Close()

	e.leave(time.Hour)
	used := e.lastUse()
	m.evictIdle(5 * time.Minute)
	if len(m.loaded()) != 0 {
		t.Fatal("the torrent is still loaded")
	}
	if folders := m.folders(); len(folders) != 1 || folders[0].used.Sub(used).Abs() > time.Second {
		t.Fatalf("the cache holds %+v, want one torrent used at %v", folders, used)
	}
	s.expect(t, s.add(t, m).watch(t), 7*mebibyte, mebibyte)
	_ = m.Close()

	m = start(t, cache)
	r = s.add(t, m).watch(t)
	s.expect(t, r, 0, 2*mebibyte)
	s.expect(t, r, 7*mebibyte, mebibyte)
}

// copyCache copies what a killed engine leaves behind.
func copyCache(t *testing.T, from string) string {
	t.Helper()
	to := t.TempDir()
	if err := os.CopyFS(to, os.DirFS(from)); err != nil {
		t.Fatal(err)
	}
	return to
}

func TestFilmGoesOnAfterAKill(t *testing.T) {
	s := newSwarm(t, 256<<10, 12*mebibyte)
	m := start(t, t.TempDir())
	peer := s.share(t, 0)
	r := s.add(t, m, peer).watch(t)
	s.expect(t, r, 0, 2*mebibyte)
	time.Sleep(1500 * time.Millisecond) // The list of complete pieces is written once a second.
	s.expect(t, r, 7*mebibyte, mebibyte)
	cache := copyCache(t, m.cfg.CacheRoot)

	r = s.add(t, start(t, cache)).watch(t)
	s.expect(t, r, 0, 2*mebibyte)
	_ = r.Close()

	// What was written last may not be on the list. It comes again, and never as zeros.
	s.expect(t, s.add(t, start(t, copyCache(t, m.cfg.CacheRoot)), peer).watch(t), 0, len(s.film))
}

func TestDeletedFilmComesAgain(t *testing.T) {
	s := newSwarm(t, 256<<10, 4*mebibyte)
	cache := t.TempDir()
	peer := s.share(t, 0)
	m := start(t, cache)
	s.expect(t, s.add(t, m, peer).watch(t), 0, len(s.film))
	_ = m.Close()

	// Somebody makes room by hand, and the list stays.
	for _, deleted := range []string{filepath.Join(filesFolder, "0"), filesFolder, ""} {
		if err := os.RemoveAll(filepath.Join(cache, s.infoHash(), deleted)); err != nil {
			t.Fatal(err)
		}
		m = start(t, cache)
		e := s.add(t, m)
		if done := e.t.BytesCompleted(); done != 0 {
			t.Fatalf("%d bytes are complete without %q", done, deleted)
		}
		e.t.AddClientPeer(peer)
		s.expect(t, e.watch(t), 0, len(s.film))
		_ = m.Close()
	}
}

// Something else wrote into the film. A damaged part is noticed when its list is gone, and comes
// again.
func TestDamagedFilmIsRepaired(t *testing.T) {
	s := newSwarm(t, 256<<10, 4*mebibyte)
	cache := t.TempDir()
	peer := s.share(t, 0)
	m := start(t, cache)
	s.expect(t, s.add(t, m, peer).watch(t), 0, len(s.film))
	_ = m.Close()
	film, err := os.OpenFile(filepath.Join(cache, s.infoHash(), filesFolder, "0"), os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := film.WriteAt(make([]byte, 100), mebibyte); err != nil {
		t.Fatal(err)
	}
	_ = film.Close()
	if err := os.WriteFile(filepath.Join(cache, s.infoHash(), listFile), []byte("damaged"), 0o600); err != nil {
		t.Fatal(err)
	}
	s.expect(t, s.add(t, start(t, cache), peer).watch(t), 0, len(s.film))
}

// The list of complete pieces is lost, but the film is still there.
func TestFilmWithoutItsListIsChecked(t *testing.T) {
	s := newSwarm(t, 256<<10, 4*mebibyte)
	cache := t.TempDir()
	m := start(t, cache)
	r := s.add(t, m, s.share(t, 0)).watch(t)
	s.expect(t, r, 0, 2*mebibyte)
	_ = r.Close()
	_ = m.Close()
	if err := os.Remove(filepath.Join(cache, s.infoHash(), listFile)); err != nil {
		t.Fatal(err)
	}
	s.expect(t, s.add(t, start(t, cache)).watch(t), 0, 2*mebibyte)
}

// A full disk stops the download. Somebody who made room and presses play again sees the film.
func TestPlayAfterAFullDisk(t *testing.T) {
	s := newSwarm(t, 256<<10, 4*mebibyte)
	e := s.add(t, start(t, t.TempDir()), s.share(t, 0))
	e.t.DisallowDataDownload()
	s.expect(t, e.watch(t), 0, len(s.film))
}

func TestTorrentWaitsForItsFolderToGo(t *testing.T) {
	m := start(t, t.TempDir())
	keep(t, m.cfg.CacheRoot, oldest, mebibyte, time.Hour)
	m.mu.Lock()
	finish := m.beginDelete(oldest)
	m.mu.Unlock()
	added := make(chan error, 1)
	go func() {
		_, err := m.EnsureEngine(oldest, types.AddOptions{})
		added <- err
	}()
	select {
	case <-added:
		t.Fatal("the torrent was opened while its files were being deleted")
	case <-time.After(200 * time.Millisecond):
	}
	finish()
	if err := <-added; err != nil {
		t.Fatal(err)
	}
}

func TestTheRoomOfADiskIsKnownHere(t *testing.T) {
	free, size, err := diskSpace(t.TempDir())
	if err != nil || free <= 0 || size < free {
		t.Fatal(free, size, err)
	}
	for size, want := range map[int64]int64{5 << 30: 512 << 20, 26 << 30: 26 << 30 / 10, 1 << 40: 4 << 30} {
		if got := spareFor(size); got != want {
			t.Errorf("a disk of %d leaves %d, want %d", size, got, want)
		}
	}
}
