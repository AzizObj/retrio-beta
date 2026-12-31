package films

import (
	"os"
	"regexp"
	"sync"
	"sync/atomic"

	"github.com/rivulet-kodi/rivulet-engine/internal/locked"
)

// TMDB gives two kinds of keys: a short one, which goes into the address, and a long one for a header.
var (
	shortKey = regexp.MustCompile(`^[0-9a-f]{32}$`)
	longKey  = regexp.MustCompile(`^[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$`)
)

func looksLikeKey(text string) bool {
	return shortKey.MatchString(text) || longKey.MatchString(text)
}

// key is the key of the person who uses the app. It never leaves this computer except to TMDB: nothing
// here gives it back, and on the disk it is locked.
type key struct {
	path    string
	lock    locked.Lock
	refused atomic.Bool // TMDB said no to it, for example because they made a new one.

	mu   sync.RWMutex
	text string
}

func openKey(path string, lock locked.Lock) *key {
	k := &key{path: path, lock: lock}
	closed, err := os.ReadFile(path)
	if err != nil {
		return k
	}
	if text, err := lock.Open(closed); err == nil && looksLikeKey(string(text)) {
		k.text = string(text)
	}
	return k
}

func (k *key) get() string {
	k.mu.RLock()
	defer k.mu.RUnlock()
	return k.text
}

// refuse remembers that TMDB said no to this key, unless there is another one by now.
func (k *key) refuse(text string) {
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.text == text {
		k.refused.Store(true)
	}
}

// set forgets the key if text is empty.
func (k *key) set(text string) error {
	k.mu.Lock()
	defer k.mu.Unlock()
	if text == "" {
		if err := os.Remove(k.path); err != nil && !os.IsNotExist(err) {
			return err
		}
	} else {
		closed, err := k.lock.Close([]byte(text))
		if err != nil {
			return err
		}
		if err := locked.WriteWhole(k.path, closed, true); err != nil {
			return err
		}
	}
	k.text = text
	k.refused.Store(false)
	return nil
}
