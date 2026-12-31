package engine

import (
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/anacrolix/torrent/metainfo"

	"github.com/rivulet-kodi/rivulet-engine/internal/logging"
	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

// The files of a torrent stay in the cache when the torrent is unloaded, so a film somebody stopped
// yesterday goes on at once. This file keeps the cache within its limit.

const (
	// How often to look at the cache.
	janitorTick = 30 * time.Second
	// A torrent used less than this ago stays. Its next request may be on the way.
	graceTime = 90 * time.Second
	// What to leave free on the disk at the most, for the film that is running and for other programs.
	spareSpace = 4 << 30
)

// folder is what the cache holds of one torrent.
type folder struct {
	infoHash string
	size     int64 // On the disk, without the parts that aren't there yet.
	used     time.Time
}

// evictIdle unloads the torrents that nobody used for the given time. Their files stay. Zero turns
// it off.
func (m *manager) evictIdle(idle time.Duration) {
	if idle <= 0 {
		return
	}
	for infoHash, e := range m.loaded() {
		m.mu.Lock()
		if m.engines[infoHash] == e && e.unusedFor(idle) {
			m.unload(infoHash, e)
		}
		m.mu.Unlock()
	}
}

// TidyCache keeps the cache in dir within its limit while there is no engine to do it.
func TidyCache(dir string, limit int64) {
	m := &manager{cfg: types.Config{CacheRoot: dir}, purging: map[string]chan struct{}{}, room: func() (int64, error) { return diskRoom(dir) }}
	m.evict(limit)
}

// evict deletes the torrents that nobody used for the longest time until the cache fits into limit
// bytes and the disk has space to spare. Torrents in use stay. A negative limit is no limit, and with
// zero every torrent goes as soon as nobody uses it.
func (m *manager) evict(limit int64) { m.evictFor(limit, 0) }

// evictFor deletes until there is as much room as wanted.
func (m *manager) evictFor(limit, wanted int64) {
	if m.mem != nil {
		return // Nothing is on the disk.
	}
	folders := m.folders()
	var size int64
	for _, f := range folders {
		size += f.size
	}
	room, err := m.room()
	if err != nil {
		room = wanted
	}
	excess := excessBytes(size, limit, room-wanted)
	for _, f := range folders {
		if excess <= 0 && limit != 0 {
			return
		}
		if m.deleteUnused(f.infoHash) {
			excess -= f.size
			logging.For("engine").Info("deleted a torrent from the cache", "info_hash", f.infoHash, "bytes", f.size)
		}
	}
}

// excessBytes returns how much a cache of the given size has to lose, on a disk with that much room.
func excessBytes(size, limit, room int64) int64 {
	if limit < 0 {
		return -room
	}
	return max(size-limit, -room)
}

// spareFor returns what to leave free on a disk of that size. The one of a TV box may have 5 GB in all.
func spareFor(size int64) int64 {
	return min(spareSpace, size/10)
}

// diskRoom returns how much may be written to the disk with dir: less than nothing if it is too full already.
func diskRoom(dir string) (int64, error) {
	free, size, err := diskSpace(dir)
	return free - spareFor(size), err
}

// Room returns how much may be written to the disk with dir. Something is left for other programs.
func Room(dir string) int64 {
	room, err := diskRoom(dir)
	if err != nil {
		return 0
	}
	return max(0, room)
}

// folders lists the torrents in the cache, the one that wasn't used for the longest time first.
func (m *manager) folders() []folder {
	entries, err := os.ReadDir(m.cfg.CacheRoot)
	if err != nil {
		return nil
	}
	loaded := m.loaded()
	var found []folder
	for _, entry := range entries {
		// A link isn't a directory here, so nothing outside the cache is counted or deleted.
		if !entry.IsDir() || !isInfoHash(entry.Name()) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		f := folder{entry.Name(), dirAllocated(filepath.Join(m.cfg.CacheRoot, entry.Name())), info.ModTime()}
		if e, ok := loaded[f.infoHash]; ok {
			f.used = e.lastUse()
		}
		found = append(found, f)
	}
	slices.SortFunc(found, func(a, b folder) int { return a.used.Compare(b.used) })
	return found
}

// deleteUnused deletes the files of a torrent, unless somebody uses it. It reports whether it did.
func (m *manager) deleteUnused(infoHash string) bool {
	m.mu.Lock()
	if m.purging[infoHash] != nil {
		m.mu.Unlock()
		return false
	}
	var finish func()
	if e, ok := m.engines[infoHash]; !ok {
		finish = m.beginDelete(infoHash)
	} else if e.unusedFor(graceTime) {
		finish = m.beginPurge(infoHash, e)
	}
	m.mu.Unlock()
	if finish == nil {
		return false
	}
	finish()
	return true
}

// unload lets go of a torrent and notes when it was used last. The caller holds m.mu.
func (m *manager) unload(infoHash string, e *engine) {
	e.t.Drop()
	delete(m.engines, infoHash)
	used := e.lastUse()
	_ = os.Chtimes(e.path, used, used)
}

// beginDelete returns the function that deletes the files of a torrent that isn't loaded. Until it is
// done, EnsureEngine waits, so it never opens files that are about to go. The caller holds m.mu and
// calls the function without it, because deleting can take a while.
func (m *manager) beginDelete(infoHash string) func() {
	done := make(chan struct{})
	m.purging[infoHash] = done
	return func() {
		if m.lists != nil {
			m.lists.wait(metainfo.NewHashFromHex(infoHash)) // Windows keeps files that are open.
		}
		_ = os.RemoveAll(filepath.Join(m.cfg.CacheRoot, infoHash))
		m.mu.Lock()
		delete(m.purging, infoHash)
		m.mu.Unlock()
		close(done)
	}
}

func (m *manager) loaded() map[string]*engine {
	m.mu.RLock()
	defer m.mu.RUnlock()
	loaded := make(map[string]*engine, len(m.engines))
	for infoHash, e := range m.engines {
		loaded[infoHash] = e
	}
	return loaded
}

// lastUse is now for a torrent somebody watches.
func (e *engine) lastUse() time.Time {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.openReaders > 0 {
		return time.Now()
	}
	return e.lastAccess
}

func (e *engine) unusedFor(d time.Duration) bool {
	return time.Since(e.lastUse()) >= d
}

func isInfoHash(name string) bool {
	return len(name) == 40 && strings.Trim(name, "0123456789abcdef") == ""
}

// dirAllocated returns the bytes the files under dir occupy on the disk.
func dirAllocated(dir string) int64 {
	var total int64
	_ = filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return nil
		}
		if info, err := entry.Info(); err == nil {
			total += allocatedSize(path, info)
		}
		return nil
	})
	return total
}
