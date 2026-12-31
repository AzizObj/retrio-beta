// Package saved keeps films on this computer, to watch them without the internet. The page of the app asks for a film
// by its link, and gets it back later with everything it needs to play: its words, its pictures and its subtitles.
//
// One film comes at a time, and it goes on from where it was after a break in the connection, a pause, or a new start of
// the app. The link of a film can hold the key of a paid service. So it is never logged, it is not in the list, and it
// is forgotten as soon as the film is here.
package saved

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"
)

// State is where a film stands.
type State string

const (
	Waiting State = "waiting" // For the films before it.
	Running State = "running"
	Paused  State = "paused"
	Failed  State = "failed"
	Ready   State = "ready"
)

// failure is why a film can't go on by itself. The page has the words for it.
type failure string

const (
	failLink failure = "link" // The link doesn't work any more. A new one helps.
	failKind failure = "kind" // There is no film behind it, or one that comes in parts.
	failRoom failure = "room" // The disk is full.
	failDisk failure = "disk" // The disk doesn't take it.
)

func (f failure) Error() string { return string(f) }

const (
	itemFile = "item.json"
	// A guard against viruses or an old disk can take the first one, and nobody would know any more what the film is.
	copyFile = "item.copy.json"
	// The person doesn't want it any more, and something of it could not be deleted yet.
	goneFile = "removed"
	metaFile = "meta.json"
	partFile = "film.part"
	filmFile = "film"
	// More than anybody keeps, and little enough to read them all at the start.
	mostFilms = 1000
	// So often a server may give nothing while other films come.
	mostMissed = 3
	// So often it is asked for a picture or a subtitle that didn't come with the film.
	mostLooks = 30
)

var (
	errUnknown = errors.New("no such film")
	errWrong   = errors.New("wrong request")
	errFull    = errors.New("too many films")
)

// Extra is a picture or a subtitle that belongs to a film.
type Extra struct {
	Key   string `json:"key"`
	Lang  string `json:"lang,omitempty"`
	Label string `json:"label,omitempty"`
	Kind  string `json:"kind,omitempty"`
	Here  bool   `json:"here"`
}

// Film is what the page sees of a film.
type Film struct {
	ID string `json:"id"`
	// The words of the page about the film. They mean nothing here.
	About     json.RawMessage `json:"about"`
	Added     int64           `json:"added"`
	State     State           `json:"state"`
	Reason    failure         `json:"reason,omitempty"`
	Size      int64           `json:"size"`
	Done      int64           `json:"done"`
	Speed     int64           `json:"speed"`
	Stalled   bool            `json:"stalled"` // The server or the internet is silent, and it tries again by itself.
	Pictures  []Extra         `json:"pictures"`
	Subtitles []Extra         `json:"subtitles"`
}

// record is what stays on the disk.
type record struct {
	Film
	Owner string            `json:"owner"`
	Link  string            `json:"link,omitempty"`
	Links map[string]string `json:"links,omitempty"` // Of the pictures and subtitles that are not here yet.
	// Where the page asks for a new link. Only the page reads it.
	Source json.RawMessage `json:"source,omitempty"`
	Kind   string          `json:"kind,omitempty"`
	Looks  int             `json:"looks,omitempty"` // For what didn't come with the film.

	gone  bool
	turns int // That it gave to other films.
	came  int // How many films had come at its last turn.
	// The turns without anything new, while other films came. So the internet was fine.
	missed int
	next   time.Time // When to look again for what didn't come with it.
	// Another link came while the server of the old one was still asked. What that one says doesn't count.
	isRenewed bool
}

// Config says where the films lie and how they come.
type Config struct {
	Folder string
	Client *http.Client
	// Room is how much may still be written.
	Room func() int64
	// Busy tells that somebody watches and waits for the internet. The films here wait then.
	Busy func() bool

	times times
}

// Manager has the films of one folder.
type Manager struct {
	config Config
	ctx    context.Context
	cancel context.CancelFunc
	wake   chan struct{}
	done   chan struct{}

	mu      sync.Mutex
	films   map[string]*record
	current *record
	stop    context.CancelFunc // Of the current one.
	closed  bool
	came    int             // The films that came since the start.
	left    map[string]bool // The folders that have to go, and something in them is still open.
}

// New reads what is in the folder and goes on with it.
func New(config Config) *Manager {
	if config.times == (times{}) {
		config.times = usualTimes
	}
	if config.Room == nil {
		config.Room = func() int64 { return 1 << 62 }
	}
	if config.Busy == nil {
		config.Busy = func() bool { return false }
	}
	ctx, cancel := context.WithCancel(context.Background())
	m := &Manager{
		config: config, ctx: ctx, cancel: cancel,
		wake: make(chan struct{}, 1), done: make(chan struct{}),
		films: map[string]*record{}, left: map[string]bool{},
	}
	m.load()
	go m.work()
	return m
}

// Close stops the film that comes now. It goes on at the next start.
func (m *Manager) Close() {
	m.mu.Lock()
	m.closed = true
	m.mu.Unlock()
	m.cancel()
	<-m.done
	m.config.Client.CloseIdleConnections()
}

func (m *Manager) path(id string, names ...string) string {
	return filepath.Join(append([]string{m.config.Folder, id}, names...)...)
}

// isID knows the names that newID makes. Nothing else in the folder is touched.
func isID(text string) bool {
	raw, err := hex.DecodeString(text)
	return err == nil && len(raw) == 8 && hex.EncodeToString(raw) == text
}

func newID() string {
	raw := make([]byte, 8)
	_, _ = rand.Read(raw) // It never fails.
	return hex.EncodeToString(raw)
}

func (m *Manager) load() {
	entries, err := os.ReadDir(m.config.Folder)
	if err != nil {
		return
	}
	for _, entry := range entries {
		// A link to another folder isn't a directory here.
		if !entry.IsDir() || !isID(entry.Name()) {
			continue
		}
		id := entry.Name()
		if m.isMarked(id) || !m.has(id, itemFile, copyFile, filmFile, partFile) {
			m.clear(id)
			continue
		}
		r := m.recordIn(id, itemFile)
		if r == nil {
			if r = m.recordIn(id, copyFile); r != nil {
				_ = m.save(r)
			}
		}
		if r == nil { // The film stays: it can be hours of somebody's internet.
			slog.Warn("saved: a film can't be read", "id", id)
			continue
		}
		m.settle(r)
		m.films[r.ID] = r
	}
}

// isMarked tells whether a film has to go. A disk that can't say it now is no reason to delete one.
func (m *Manager) isMarked(id string) bool {
	_, err := os.Lstat(m.path(id, goneFile))
	return err == nil
}

// has tells whether one of the files is there, or can be.
func (m *Manager) has(id string, names ...string) bool {
	return slices.ContainsFunc(names, func(name string) bool {
		_, err := os.Lstat(m.path(id, name))
		return !errors.Is(err, os.ErrNotExist)
	})
}

func (m *Manager) recordIn(id, name string) *record {
	data, err := os.ReadFile(m.path(id, name))
	r := &record{}
	if err != nil || json.Unmarshal(data, r) != nil || r.ID != id {
		return nil
	}
	return r
}

// settle compares a record with what is on the disk.
func (m *Manager) settle(r *record) {
	r.Speed, r.Stalled = 0, false
	if whole, err := os.Stat(m.path(r.ID, filmFile)); err == nil {
		r.State, r.Reason, r.Size, r.Done = Ready, "", whole.Size(), whole.Size()
		return
	}
	r.Done = 0
	if part, err := os.Stat(m.path(r.ID, partFile)); err == nil {
		r.Done = part.Size()
	}
	switch r.State {
	case Ready: // Somebody deleted the file.
		r.State, r.Reason = Failed, failLink
	case Running:
		r.State = Waiting
	}
}

// save writes a record. The caller holds the lock.
func (m *Manager) save(r *record) error {
	data, err := json.Marshal(r)
	if err != nil {
		return err
	}
	if err := writeWhole(m.path(r.ID, itemFile), data); err != nil {
		return err
	}
	// From here on it is what the next start reads.
	if err := writeWhole(m.path(r.ID, copyFile), data); err != nil {
		slog.Warn("saved: the copy of a record can't be written", "id", r.ID)
	}
	return nil
}

// writeWhole leaves the old file if the computer goes off in the middle.
func writeWhole(path string, data []byte) error {
	file, err := os.CreateTemp(filepath.Dir(path), "new-*")
	if err != nil {
		return err
	}
	if _, err = file.Write(data); err == nil {
		err = file.Sync() // The new name could come to the disk before what is in the file.
	}
	if closing := file.Close(); err == nil {
		err = closing
	}
	if err == nil {
		err = os.Rename(file.Name(), path)
	}
	if err != nil {
		_ = os.Remove(file.Name())
	}
	return err
}

// Wish is a film that the page asks for.
type Wish struct {
	Owner  string          `json:"owner"`
	Link   string          `json:"link"`
	About  json.RawMessage `json:"about"`
	Meta   json.RawMessage `json:"meta"`
	Source json.RawMessage `json:"source"`
	// By their names: "poster".
	Pictures  map[string]string `json:"pictures"`
	Subtitles []struct {
		Lang  string `json:"lang"`
		Label string `json:"label"`
		Link  string `json:"link"`
	} `json:"subtitles"`
}

func isLink(address string) bool {
	parsed, err := url.Parse(address)
	return err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Host != ""
}

// Add begins with a film, after those that were asked for before it.
func (m *Manager) Add(wish Wish) (Film, error) {
	if !isLink(wish.Link) || !json.Valid(wish.About) || len(wish.Subtitles) > mostExtras || len(wish.Pictures) > mostExtras {
		return Film{}, errWrong
	}
	r := &record{Owner: wish.Owner, Link: wish.Link, Source: wish.Source, Links: map[string]string{}}
	r.ID, r.About, r.Added, r.State = newID(), wish.About, time.Now().UnixMilli(), Waiting
	r.Pictures, r.Subtitles = []Extra{}, []Extra{}
	for key, link := range wish.Pictures {
		if isName(key) && isLink(link) {
			r.Pictures = append(r.Pictures, Extra{Key: key})
			r.Links[key] = link
		}
	}
	for _, one := range wish.Subtitles {
		if isLink(one.Link) {
			key := "sub" + hex.EncodeToString([]byte{byte(len(r.Subtitles))})
			r.Subtitles = append(r.Subtitles, Extra{Key: key, Lang: one.Lang, Label: one.Label})
			r.Links[key] = one.Link
		}
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed || len(m.films) >= mostFilms {
		return Film{}, errFull
	}
	if err := os.MkdirAll(m.path(r.ID), 0o700); err != nil {
		return Film{}, err
	}
	if json.Valid(wish.Meta) {
		if err := writeWhole(m.path(r.ID, metaFile), wish.Meta); err != nil {
			_ = os.RemoveAll(m.path(r.ID))
			return Film{}, err
		}
	}
	if err := m.save(r); err != nil {
		_ = os.RemoveAll(m.path(r.ID))
		return Film{}, err
	}
	m.films[r.ID] = r
	m.nudge()
	return r.view(), nil
}

// isName keeps the names of pictures apart from those of subtitles, and out of other folders.
func isName(key string) bool {
	return key == "poster" || key == "background" || key == "logo"
}

func (r *record) view() Film {
	film := r.Film
	film.Pictures, film.Subtitles = slices.Clone(r.Pictures), slices.Clone(r.Subtitles)
	return film
}

// List has the films of one person, the oldest first.
func (m *Manager) List(owner string) []Film {
	m.mu.Lock()
	defer m.mu.Unlock()
	films := []Film{}
	for _, r := range m.films {
		if r.Owner == owner && !r.gone {
			films = append(films, r.view())
		}
	}
	slices.SortFunc(films, func(a, b Film) int { return cmp.Or(cmp.Compare(a.Added, b.Added), cmp.Compare(a.ID, b.ID)) })
	return films
}

// Give makes the films of one person those of another. For nobody they are deleted.
func (m *Manager) Give(owner, to string) error {
	if owner == "" || owner == to {
		return errWrong
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, r := range m.films {
		if r.Owner != owner || r.gone {
			continue
		}
		if to == "" {
			m.remove(r)
			continue
		}
		r.Owner = to
		if err := m.save(r); err != nil {
			r.Owner = owner // The rest is asked for again.
			return err
		}
	}
	return nil
}

// find needs the lock.
func (m *Manager) find(id string) (*record, error) {
	if r := m.films[id]; r != nil && !r.gone {
		return r, nil
	}
	return nil, errUnknown
}

// Source is where the page asks for a new link.
func (m *Manager) Source(id string) (json.RawMessage, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r, err := m.find(id)
	if err != nil {
		return nil, err
	}
	return r.Source, nil
}

// Pause stops a film where it is.
func (m *Manager) Pause(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	r, err := m.find(id)
	if err != nil || r.State != Running && r.State != Waiting {
		return err
	}
	r.State, r.Speed, r.Stalled = Paused, 0, false
	if m.current == r {
		m.stop()
	}
	return m.save(r)
}

// Resume goes on with a film that was paused or failed. With a link, from there. One that is on its way takes a new link too,
// because its server can be gone for good.
func (m *Manager) Resume(id, link string) error {
	if link != "" && !isLink(link) {
		return errWrong
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	r, err := m.find(id)
	isComing := err == nil && (r.State == Running || r.State == Waiting)
	if err != nil || r.State == Ready || isComing && link == "" {
		return err
	}
	isOther := link != "" && link != r.Link
	if isOther {
		r.Link = link
	}
	r.turns, r.missed = 0, 0
	if isComing {
		if isOther && m.current == r {
			r.isRenewed = true
			m.stop()
		}
		return m.save(r)
	}
	r.State, r.Reason = Waiting, ""
	m.nudge()
	return m.save(r)
}

// Remove deletes a film and all that belongs to it.
func (m *Manager) Remove(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	r, err := m.find(id)
	if err != nil {
		return err
	}
	m.remove(r)
	return nil
}

// remove needs the lock. A film that plays can't be deleted now. The mark says that it goes later, and never comes back.
func (m *Manager) remove(r *record) {
	r.gone = true
	if err := os.WriteFile(m.path(r.ID, goneFile), nil, 0o600); err != nil {
		slog.Warn("saved: a film can't be marked", "id", r.ID)
	}
	if m.current == r {
		m.stop() // The worker still has its file open.
		return
	}
	m.erase(r)
}

// erase needs the lock.
func (m *Manager) erase(r *record) {
	delete(m.films, r.ID)
	m.clear(r.ID)
}

// clear needs the lock. The mark goes last.
func (m *Manager) clear(id string) {
	entries, err := os.ReadDir(m.path(id))
	for _, entry := range entries {
		if entry.Name() != goneFile {
			err = errors.Join(err, os.RemoveAll(m.path(id, entry.Name())))
		}
	}
	if err == nil {
		err = os.RemoveAll(m.path(id))
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		m.left[id] = true
		return
	}
	delete(m.left, id)
}

// tidy tries again to delete what somebody still had open.
func (m *Manager) tidy() {
	m.mu.Lock()
	defer m.mu.Unlock()
	for id := range m.left {
		m.clear(id)
	}
}

func (m *Manager) nudge() {
	select {
	case m.wake <- struct{}{}:
	default:
	}
}

// begin takes the film that waits the longest, and one that gave its turn away comes after the others. When none waits, it
// takes one that is here without all of its pictures and subtitles. It is nil when there is nothing to do.
func (m *Manager) begin() (next *record, ctx context.Context, isHere bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, r := range m.films {
		if r.State == Waiting && !r.gone && (next == nil || inTurn(r, next) < 0) {
			next = r
		}
	}
	if next != nil {
		next.State, next.isRenewed = Running, false
	} else {
		for _, r := range m.films {
			if r.State == Ready && !r.gone && len(r.Links) > 0 && time.Now().After(r.next) {
				next, isHere = r, true
				break
			}
		}
	}
	if next == nil {
		return nil, nil, false
	}
	ctx, stop := context.WithCancel(m.ctx)
	m.current, m.stop = next, stop
	return next, ctx, isHere
}

func inTurn(a, b *record) int {
	return cmp.Or(cmp.Compare(a.turns, b.turns), cmp.Compare(a.Added, b.Added), cmp.Compare(a.ID, b.ID))
}

func (m *Manager) othersWait() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, r := range m.films {
		if r.State == Waiting && !r.gone {
			return true
		}
	}
	return false
}

func (m *Manager) work() {
	defer close(m.done)
	look := time.NewTicker(m.config.times.look)
	defer look.Stop()
	for m.ctx.Err() == nil {
		m.tidy()
		r, ctx, isHere := m.begin()
		switch {
		case r == nil:
			select {
			case <-m.wake:
			case <-look.C:
			case <-m.ctx.Done():
			}
		case isHere:
			// The rest gets another turn later, and films that wait don't wait long for a subtitle.
			ctx, cancel := context.WithTimeout(ctx, 2*m.config.times.extra)
			m.fetchExtras(ctx, r)
			cancel()
			m.looked(r)
		default:
			m.finish(r, m.fetch(ctx, r))
		}
	}
}

// looked is after another try for the pictures and subtitles that didn't come with a film.
func (m *Manager) looked(r *record) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.stop()
	m.current = nil
	if r.gone {
		m.erase(r)
		return
	}
	r.next = time.Now().Add(m.config.times.look)
	if r.Looks++; r.Looks >= mostLooks {
		r.Links = nil // A link can have a key in it, so it doesn't stay forever.
	}
	_ = m.save(r)
}

// finish writes down how it went. A film that was paused or removed in the meantime has its state already.
func (m *Manager) finish(r *record, err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.stop()
	m.current = nil
	r.Speed, r.Stalled = 0, false
	if r.gone {
		m.erase(r)
		return
	}
	var why failure
	switch {
	case err == nil:
		r.State, r.Reason, r.Link, r.Source, r.Looks = Ready, "", "", nil, 0
		r.next = time.Time{} // A server that was silent for a picture can have it now.
		m.came++
	case r.State != Running: // Paused.
	case r.isRenewed:
		r.State = Waiting
	case errors.Is(err, errLater):
		m.passTurn(r)
	case errors.As(err, &why):
		r.State, r.Reason = Failed, why
		slog.Warn("saved: a film stopped", "id", r.ID, "why", string(why))
	default: // The app ends.
		r.State = Waiting
	}
	if err := m.save(r); err != nil {
		slog.Warn("saved: a record can't be written", "id", r.ID)
	}
}

// passTurn needs the lock. Without the internet nobody is at fault, and the film waits. But when others come and this one never
// does, it needs another link, and the page looks for it.
func (m *Manager) passTurn(r *record) {
	r.State = Waiting
	if r.turns++; r.turns > 1 && m.came > r.came {
		r.missed++
	}
	r.came = m.came
	if r.missed >= mostMissed {
		r.State, r.Reason, r.turns, r.missed = Failed, failLink, 0, 0
	}
}
