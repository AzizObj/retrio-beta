package films

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/locked"
)

const (
	// TMDB allows to keep its data for six months.
	oldest  = 180 * 24 * time.Hour
	maxRoom = 128 << 20
)

// store keeps answers on the disk, one file for each.
type store struct{ folder string }

func (s store) path(name string) string {
	sum := sha256.Sum256([]byte(name))
	return filepath.Join(s.folder, hex.EncodeToString(sum[:16])+".json")
}

// load tells how old the answer is. It is false if there is none that may still be used.
func (s store) load(name string, answer any) (time.Duration, bool) {
	path := s.path(name)
	file, err := os.Stat(path)
	if err != nil {
		return 0, false
	}
	age := time.Since(file.ModTime())
	// It was written while the clock was ahead. It may be used, but it is not a new one.
	if age < -time.Hour {
		age = oldest
	}
	data, err := os.ReadFile(path)
	if err != nil || age > oldest || json.Unmarshal(data, answer) != nil {
		return 0, false
	}
	return age, true
}

func (s store) save(name string, answer any) {
	data, err := json.Marshal(answer)
	if err != nil || os.MkdirAll(s.folder, 0o700) != nil {
		return
	}
	_ = locked.WriteWhole(s.path(name), data, false) // Without it TMDB is asked again.
}

// tidy keeps the folder small. The oldest answers go first.
func (s store) tidy() {
	entries, err := os.ReadDir(s.folder)
	if err != nil {
		return
	}
	var files []os.FileInfo
	for _, entry := range entries {
		if file, err := entry.Info(); err == nil && file.Mode().IsRegular() {
			files = append(files, file)
		}
	}
	slices.SortFunc(files, func(a, b os.FileInfo) int { return cmp.Compare(b.ModTime().Unix(), a.ModTime().Unix()) })
	// When even the newest one is that old, the clock may have jumped, and without the internet nothing would be left. None of
	// them is used as long as they seem old, and they go once there is a new one.
	hasNew := len(files) > 0 && time.Since(files[0].ModTime()) <= oldest
	var room int64
	for _, file := range files {
		if room += file.Size(); room > maxRoom || hasNew && time.Since(file.ModTime()) > oldest {
			_ = os.Remove(filepath.Join(s.folder, file.Name()))
		}
	}
}
