package noir

import (
	"errors"
	"math"
	"sync"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/engine"
	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

const (
	// Bounds for the number of connections somebody can choose. Fewer find no fast peer, more only cost.
	fewestPeers = 20
	mostPeers   = 200
	// Memory for somebody who wants no cache on the disk. Half of it is read ahead.
	memoryCache = 128 << 20
	// How often to look whether the limit of the cache was changed.
	tidyTime = 30 * time.Second
)

var errClosed = errors.New("the engine is ending")

// lazyEngines starts BitTorrent with the first torrent. It opens a port for other computers and joins
// their network, and somebody who watches direct links needs neither.
// Take change before mu when both are needed, and release mu before calling the manager or touching disk.
type lazyEngines struct {
	config types.Config
	store  types.SettingsStore
	memory int64 // See Config.

	change   sync.Mutex
	mu       sync.Mutex
	engine   types.EngineManager // Nil until the first torrent.
	inMemory bool                // The engine writes nothing to the disk.
	done     chan struct{}       // Closed by Close.
	users    int
	used     uint64
	idle     chan struct{}
}

func newLazyEngines(config types.Config, store types.SettingsStore) *lazyEngines {
	return &lazyEngines{config: config, store: store, done: make(chan struct{})}
}

// keepTidy handles the disk cache when BitTorrent has no disk storage open.
func (l *lazyEngines) keepTidy(every time.Duration) {
	ticker := time.NewTicker(every)
	defer ticker.Stop()
	last := int64(-1)
	var lastEngine types.EngineManager
	for {
		select {
		case <-l.done:
			return
		case <-ticker.C:
		}
		current, allowed := l.canTidy()
		if limit := l.cacheSize(); allowed && (limit != last || current != lastEngine) {
			current, allowed = l.tidyDisk(limit, engine.TidyCache)
			if allowed {
				last = limit
			}
		}
		lastEngine = current
	}
}

func (l *lazyEngines) tidyDisk(limit int64, tidy func(string, int64)) (types.EngineManager, bool) {
	l.change.Lock()
	defer l.change.Unlock()
	current, allowed := l.canTidy()
	if allowed {
		tidy(l.config.CacheRoot, limit)
	}
	return current, allowed
}

func (l *lazyEngines) canTidy() (types.EngineManager, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	select {
	case <-l.done:
		return nil, false
	default:
		return l.engine, l.engine == nil || l.inMemory
	}
}

func (l *lazyEngines) EnsureEngine(hash string, options types.AddOptions) (types.Engine, error) {
	engines, err := l.acquire()
	if err != nil {
		return nil, err
	}
	defer l.release()
	return engines.EnsureEngine(hash, options)
}

func (l *lazyEngines) acquire() (types.EngineManager, error) {
	select {
	case <-l.done:
		return nil, errClosed
	default:
	}
	inMemory := l.cacheSize() == 0
	l.mu.Lock()
	current := l.engine
	if current != nil && (l.inMemory == inMemory || l.users != 0) {
		l.pin()
		l.mu.Unlock()
		return current, nil
	}
	l.mu.Unlock()
	if current == nil {
		l.change.Lock()
	} else if !l.change.TryLock() {
		// A running engine can serve a viewer while the disk cache is being tidied.
		if current := l.running(); current != nil {
			return current, nil
		}
		l.change.Lock()
	}
	defer l.change.Unlock()

	select {
	case <-l.done:
		return nil, errClosed
	default:
	}
	inMemory = l.cacheSize() == 0
	l.mu.Lock()
	current = l.engine
	if current != nil && (l.inMemory == inMemory || l.users != 0) {
		l.pin()
		l.mu.Unlock()
		return current, nil
	}
	used := l.used
	l.mu.Unlock()
	if current != nil {
		busy := len(current.ListEngines()) > 0
		l.mu.Lock()
		if busy || l.used != used {
			l.pin()
			l.mu.Unlock()
			return current, nil
		}
		l.engine = nil
		l.mu.Unlock()
		_ = current.Close()
	}
	return l.start(inMemory)
}

// start opens a new manager while change excludes cache cleanup and shutdown.
func (l *lazyEngines) start(inMemory bool) (types.EngineManager, error) {
	config := l.config
	if inMemory {
		config.MemoryCacheSize = memoryCache
		if l.memory > 0 {
			config.MemoryCacheSize = min(memoryCache, l.memory)
		}
	}
	config.PeersPerTorrent = int(min(max(l.number("btMaxConnections", 0), fewestPeers), mostPeers))
	engines, err := engine.New(config)
	if err != nil {
		return nil, err
	}
	live := engines.(interface {
		StartJanitor(cacheSize func() int64)
		SetLimitFn(limits func() (down, up int64))
		SetSoftLimitFn(limit func() (speed int64, peers int))
	})
	live.StartJanitor(l.cacheSize)
	live.SetLimitFn(func() (down, up int64) {
		if seeding, ok := l.store.Get("seedingEnabled").(bool); ok && !seeding {
			up = 1 // Zero is no limit.
		}
		return l.number("btDownloadSpeedHardLimit", 0), up
	})
	live.SetSoftLimitFn(func() (int64, int) {
		return l.number("btDownloadSpeedSoftLimit", 0), int(min(l.number("btMinPeersForStable", 0), mostPeers))
	})
	l.mu.Lock()
	l.engine, l.inMemory = engines, inMemory
	l.pin()
	l.mu.Unlock()
	return engines, nil
}

// cacheSize is negative without a limit.
func (l *lazyEngines) cacheSize() int64 {
	return l.number("cacheSize", -1)
}

// number reads a setting. Without a limit the page stores null, which is none here as well.
func (l *lazyEngines) number(name string, none int64) int64 {
	switch n := l.store.Get(name).(type) {
	case float64:
		if n >= math.MaxInt64 {
			return math.MaxInt64
		}
		return int64(max(n, float64(none)))
	case int:
		return max(int64(n), none)
	case int64:
		return max(n, none)
	}
	return none
}

func (l *lazyEngines) running() types.EngineManager {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.engine != nil {
		l.pin()
	}
	return l.engine
}

// pin protects the manager from closing until the caller releases it. mu is locked.
func (l *lazyEngines) pin() {
	l.users++
	l.used++
}

func (l *lazyEngines) release() {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.users--; l.users == 0 && l.idle != nil {
		close(l.idle)
		l.idle = nil
	}
}

func (l *lazyEngines) GetEngine(hash string) (types.Engine, bool) {
	if engines := l.running(); engines != nil {
		defer l.release()
		return engines.GetEngine(hash)
	}
	return nil, false
}

func (l *lazyEngines) RemoveEngine(hash string) error {
	if engines := l.running(); engines != nil {
		defer l.release()
		return engines.RemoveEngine(hash)
	}
	return nil
}

func (l *lazyEngines) RemoveAll() {
	if engines := l.running(); engines != nil {
		defer l.release()
		engines.RemoveAll()
	}
}

func (l *lazyEngines) ListEngines() []string {
	if engines := l.running(); engines != nil {
		defer l.release()
		return engines.ListEngines()
	}
	return []string{}
}

func (l *lazyEngines) AllStats() map[string]*types.Stats {
	if engines := l.running(); engines != nil {
		defer l.release()
		return engines.AllStats()
	}
	return map[string]*types.Stats{}
}

func (l *lazyEngines) Close() error {
	l.change.Lock()
	defer l.change.Unlock()
	l.mu.Lock()
	select {
	case <-l.done:
		l.mu.Unlock()
		return nil
	default:
		close(l.done)
	}
	current := l.engine
	l.engine = nil
	if l.users != 0 {
		l.idle = make(chan struct{})
	}
	idle := l.idle
	l.mu.Unlock()
	if current == nil {
		return nil
	}
	if idle != nil {
		<-idle
	}
	return current.Close()
}
