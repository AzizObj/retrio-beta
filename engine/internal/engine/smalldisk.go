package engine

import (
	"cmp"
	"maps"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/metainfo"

	"github.com/rivulet-kodi/rivulet-engine/internal/logging"
)

// A film can be larger than what is free on the disk. It isn't kept whole then: the engine fetches what somebody is about to
// watch, and gives the space of what they have seen back to the disk.

// roomTick is how often to look. The fastest line writes far less than leastRoom in this time.
const roomTick = 2 * time.Second

// narrow says how to live with a small disk.
type narrow struct {
	least  int64 // With less room than this a film isn't fetched whole, and gives space back.
	more   int64 // What it gives back on top of that, so it isn't done all the time.
	behind int64 // What stays behind every viewer, for a jump back.
	ahead  int64 // What stays before every viewer. Twice what is fetched ahead.
	edge   int64 // The first and the last part of a film stay: the players need them for every jump.

	next time.Time // A disk that doesn't take parts of a file back isn't asked all the time.
}

// deafDisk is how long a disk isn't asked again.
const deafDisk = time.Minute

// The pieces on their way when a film stops coming whole are written in any case. So least is much more than a tick takes, and
// the space that is always spared (see spareFor) is still behind it.
var usualNarrow = narrow{least: 1 << 30, more: 512 << 20, behind: 128 << 20, ahead: 256 << 20, edge: 16 << 20}

// keepRoom looks whether the disk gets too full while somebody watches. Films that nobody watches go first.
func (m *manager) keepRoom(limit int64) {
	if m.mem != nil {
		return
	}
	watched := slices.DeleteFunc(slices.Collect(maps.Values(m.loaded())), func(e *engine) bool {
		viewers, _ := e.viewers()
		return len(viewers) == 0
	})
	if len(watched) == 0 {
		return // The janitor is enough.
	}
	room, err := m.room()
	if err != nil || room >= m.narrow.least {
		return
	}
	m.evictFor(limit, m.narrow.least)
	if room, err = m.room(); err != nil || room >= m.narrow.least || time.Now().Before(m.narrow.next) {
		return
	}
	for _, e := range watched {
		if given := e.giveRoom(m, m.narrow.least+m.narrow.more-room); given > 0 {
			logging.For("engine").Info("a small disk: gave seen parts of a film back", "info_hash", e.infoHash, "bytes", given)
			room += given
		}
		if room >= m.narrow.least {
			return
		}
	}
}

// viewer is where somebody watches, in bytes from the start of the torrent.
type viewer struct{ file, at int64 }

func (e *engine) viewers() (viewers []viewer, files map[int]bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	files = map[int]bool{}
	for r := range e.readers {
		viewers = append(viewers, viewer{int64(r.idx), r.base + r.at.Load()})
		files[r.idx] = true
	}
	return viewers, files
}

// giveRoom stops to fetch the film whole, and deletes parts of it until there is as much room as wanted.
func (e *engine) giveRoom(m *manager, wanted int64) (given int64) {
	if !e.hasInfo() || m.lists == nil {
		return 0
	}
	viewers, watched := e.viewers()
	if len(viewers) == 0 {
		return 0 // It goes as a whole when nobody comes back to it.
	}
	files := e.t.Files()
	// When nothing comes, nothing fills the disk. And without the internet what is here can't come again.
	if e.t.Stats().ActivePeers == 0 || !slices.ContainsFunc(slices.Collect(maps.Keys(watched)), func(i int) bool {
		return files[i].BytesCompleted() < files[i].Length()
	}) {
		return 0
	}
	e.mu.Lock()
	isNew := e.window == 0
	e.window = m.narrow.ahead / 2
	e.mu.Unlock()
	if isNew {
		for i := range watched {
			files[i].SetPriority(torrent.PiecePriorityNone) // The window of a viewer has its own.
		}
		e.forgetNext()
	}

	var hash metainfo.Hash
	if hash.FromHexString(e.infoHash) != nil {
		return 0
	}
	list, length := m.lists.list(hash), e.t.Info().PieceLength
	type part struct {
		piece, file int
		at          int64 // In the file.
		far         int64 // From the viewers, less than nothing behind them. What was seen goes first, then what is farthest ahead.
	}
	var parts []part
	for i, file := range files {
		begin, end := file.Offset(), file.Offset()+file.Length()
		// Only pieces that lie in one file.
		for p := (begin + length - 1) / length; (p+1)*length <= end; p++ {
			from, to := p*length, (p+1)*length
			if watched[i] && (from < begin+m.narrow.edge || to > end-m.narrow.edge) || !list.completion(int(p)).Complete {
				continue
			}
			far, isNear := int64(math.MinInt64), false
			for _, at := range viewers {
				isNear = isNear || to > at.at-m.narrow.behind && from < at.at+m.narrow.ahead
				far = max(far, from-at.at)
			}
			if !isNear {
				parts = append(parts, part{int(p), i, from - begin, far})
			}
		}
	}
	slices.SortFunc(parts, func(a, b part) int {
		return cmp.Or(cmp.Compare(min(1, a.far), min(1, b.far)), cmp.Compare(b.far, a.far), cmp.Compare(a.piece, b.piece))
	})
	parts = parts[:min(int64(len(parts)), (wanted+length-1)/length)]
	if len(parts) == 0 {
		return 0
	}

	// Nobody may believe in a piece that is gone, whatever happens now.
	for _, one := range parts {
		list.forget(one.piece)
	}
	// Until its place is free nobody writes a piece again: it would go with the old one.
	gone, broken := 0, -1
	defer func() {
		for i := gone; i < len(parts); i++ {
			list.left(parts[i].piece, i != broken)
		}
		for _, one := range parts {
			if done := m.refetchPiece(hash, one.piece); done != nil {
				<-done
			}
		}
	}()
	if err := list.invalidate(); err != nil {
		logging.For("engine").Warn("a small disk: the list can't be written", "err", err)
		return 0
	}
	slices.SortFunc(parts, func(a, b part) int { return cmp.Or(cmp.Compare(a.file, b.file), cmp.Compare(a.at, b.at)) })
	var file *os.File
	opened := -1
	for i, one := range parts {
		if one.file != opened {
			if file != nil {
				_ = file.Close()
			}
			var err error
			if file, err = os.OpenFile(filepath.Join(m.cfg.CacheRoot, e.infoHash, filesFolder, strconv.Itoa(one.file)), os.O_RDWR, 0); err == nil {
				err = hollow(file)
			}
			if err != nil {
				logging.For("engine").Warn("a small disk: it gives nothing back", "err", err)
				m.narrow.next = time.Now().Add(deafDisk)
				break
			}
			opened = one.file
		}
		if err := punch(file, one.at, length); err != nil {
			logging.For("engine").Warn("a small disk: a part can't be deleted", "err", err)
			m.narrow.next, broken = time.Now().Add(deafDisk), i
			break
		}
		list.left(one.piece, false)
		gone++
		given += length
	}
	if file != nil {
		_ = file.Close()
	}
	return given
}
