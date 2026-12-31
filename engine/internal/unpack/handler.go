package unpack

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/lz"
	"github.com/rivulet-kodi/rivulet-engine/internal/netguard"
)

const (
	maxBody    = 1 << 20
	maxVolumes = 2000
	maxBoxes   = 64
	listTime   = 45 * time.Second
	// A film hardly gets smaller in an archive. What does is made to fill the disk.
	maxGrowth = 40
)

// Config says where compressed films are unpacked, and who may be asked for the others.
type Config struct {
	Dir        string
	Room       func() int64 // how much may be written to Dir
	OnlyPublic bool
	Memory     int64 // A dictionary cannot take more than the film's budget.
}

// Handler answers what Stremio asks its server about archives and Usenet:
//
//	POST /{kind}/create[/{key}]    remembers the addresses and answers {"key": …}
//	GET  /{kind}/stream?key=…&o=…  the film
//	GET  /{kind}/create?lz=…       both in one
type Handler struct {
	memory  int64
	client  *http.Client
	control func(network, address string, c syscall.RawConn) error
	films   films

	mu     sync.Mutex
	boxes  map[string]*box
	closed chan struct{}
	work   sync.WaitGroup
}

// New starts with an empty folder: what is in it was left by a sudden end.
func New(config Config) *Handler {
	_ = os.RemoveAll(config.Dir)
	h := &Handler{memory: config.Memory,
		client: newClient(config.OnlyPublic), control: netguard.DialControl(config.OnlyPublic),
		films: films{dir: config.Dir, room: config.Room, known: map[filmKey]*unpacked{}},
		boxes: map[string]*box{}, closed: make(chan struct{}),
	}
	h.work.Go(h.keepTidy)
	return h
}

// box is an archive, or a release on Usenet, that the app asked for.
type box struct {
	kind    string
	urls    []string // of the volumes, or of the lists of articles
	servers []string
	want    choice

	viewers  int // These three are guarded by Handler.mu.
	lastUsed time.Time
	dropped  bool

	mu    sync.Mutex
	lists map[string]*shared[*contents]
}

// contents is what was found in a box.
type contents struct {
	items  []item
	packed int64 // the size of all volumes
	news   *usenet
}

func kindOf(name string) bool {
	switch name {
	case "rar", "zip", "7zip", "tar", "tgz", "nzb":
		return true
	}
	return false
}

// Before returns a handler that takes what is for it, and leaves the rest to next.
func (h *Handler) Before(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
		if !kindOf(parts[0]) {
			next.ServeHTTP(w, r)
			return
		}
		action := ""
		if len(parts) > 1 {
			action = parts[1]
		}
		switch read := r.Method == http.MethodGet || r.Method == http.MethodHead; {
		case action == "create" && r.Method == http.MethodPost && len(parts) <= 3:
			h.create(w, r, parts[0], strings.Join(parts[2:], ""))
		case action == "create" && read && len(parts) == 2:
			h.createAndStream(w, r, parts[0])
		case action == "stream" && read && len(parts) == 2:
			h.stream(w, r, r.URL.Query().Get("key"), r.URL.Query().Get("o"))
		case action == "stream" && read && parts[0] == "nzb" && len(parts) <= 4:
			h.stream(w, r, parts[2], "")
		default:
			http.NotFound(w, r)
		}
	})
}

var keyName = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

func (h *Handler) create(w http.ResponseWriter, r *http.Request, kind, key string) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		answerError(w, http.StatusBadRequest, "the request is too long")
		return
	}
	b, err := readBox(kind, body)
	if err != nil {
		answerError(w, http.StatusBadRequest, err.Error())
		return
	}
	switch {
	case key == "":
		// The same request gets the same key: whoever comes back to a film finds it as it was left.
		key = keyOf("create", kind, string(body))
		h.put(key, b, false, false)
	case keyName.MatchString(key):
		h.put(key, b, true, false)
	default:
		answerError(w, http.StatusBadRequest, "the key has characters that aren't allowed")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"key": key})
}

func keyOf(parts ...string) string {
	sum := sha256.Sum256([]byte(strings.Join(parts, "\x00")))
	return hex.EncodeToString(sum[:])
}

// createAndStream doesn't send the player to another address, as Stremio's server does. The token would
// get lost on the way.
func (h *Handler) createAndStream(w http.ResponseWriter, r *http.Request, kind string) {
	packed := r.URL.Query().Get("lz")
	key := keyOf("lz", kind, packed)
	b := h.enter(key)
	if b == nil {
		text, err := lz.Decode(packed, maxBody)
		if err != nil {
			answerError(w, http.StatusBadRequest, "the address is damaged")
			return
		}
		b, err = readBox(kind, []byte(text))
		if err != nil {
			answerError(w, http.StatusBadRequest, err.Error())
			return
		}
		b = h.put(key, b, false, true)
	}
	h.streamBox(w, r, b, "")
}

// readBox reads a list of addresses, or an object with one and with the choice of the file. Every address
// is a text, or [address, size], or {"url": address}.
func readBox(kind string, body []byte) (*box, error) {
	var whole struct {
		URLs    []json.RawMessage `json:"urls"`
		NZB     string            `json:"nzbUrl"`
		NZBs    []string          `json:"nzbUrls"`
		Servers []string          `json:"servers"`
	}
	b := &box{kind: kind, lists: map[string]*shared[*contents]{}, lastUsed: time.Now()}
	b.want.index = -1
	if json.Unmarshal(body, &whole.URLs) != nil {
		err := json.Unmarshal(body, &whole)
		if err == nil {
			b.want, err = readChoice(body)
		}
		if err != nil {
			return nil, errors.New("the request can't be read")
		}
	}
	if kind == "nzb" {
		if b.urls, b.servers = whole.NZBs, whole.Servers; whole.NZB != "" {
			b.urls = []string{whole.NZB}
		}
		if len(b.servers) == 0 {
			return nil, errors.New("no news server is given")
		}
		b.servers = b.servers[:min(len(b.servers), 10)]
	} else {
		for _, raw := range whole.URLs {
			b.urls = append(b.urls, readAddress(raw))
		}
	}
	if len(b.urls) == 0 || len(b.urls) > maxVolumes {
		return nil, errors.New("no address is given, or too many")
	}
	return b, nil
}

func readAddress(raw json.RawMessage) string {
	var address string
	if json.Unmarshal(raw, &address) == nil {
		return address
	}
	var pair []json.RawMessage
	if json.Unmarshal(raw, &pair) == nil && len(pair) > 0 {
		_ = json.Unmarshal(pair[0], &address)
		return address
	}
	var object struct {
		URL string `json:"url"`
	}
	_ = json.Unmarshal(raw, &object)
	return object.URL
}

// enter finds a box, which stays as it is until everybody left.
func (h *Handler) enter(key string) *box {
	h.mu.Lock()
	defer h.mu.Unlock()
	b := h.boxes[key]
	if b != nil {
		b.viewers++
	}
	return b
}

func (h *Handler) leave(b *box) {
	h.mu.Lock()
	defer h.mu.Unlock()
	b.viewers--
	b.lastUsed = time.Now()
	if b.dropped && b.viewers == 0 {
		h.work.Go(func() { h.empty(b) })
	}
}

// drop takes a box out of the list. h.mu is locked.
func (h *Handler) drop(key string) {
	b := h.boxes[key]
	delete(h.boxes, key)
	if b.dropped = true; b.viewers == 0 {
		h.work.Go(func() { h.empty(b) })
	}
}

// put can enter the chosen box before any other request can take it out of the list.
func (h *Handler) put(key string, b *box, replace, watch bool) *box {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.boxes == nil { // It is closed.
		return nil
	}
	if old := h.boxes[key]; old != nil {
		if replace {
			h.drop(key)
		} else {
			b = old
		}
	}
	h.boxes[key] = b
	if watch {
		b.viewers++
	}
	for len(h.boxes) > maxBoxes {
		oldest := ""
		for other, b := range h.boxes {
			if other != key && b.viewers == 0 && (oldest == "" || b.lastUsed.Before(h.boxes[oldest].lastUsed)) {
				oldest = other
			}
		}
		if oldest == "" {
			break
		}
		h.drop(oldest)
	}
	return b
}

func (h *Handler) stream(w http.ResponseWriter, r *http.Request, key, options string) {
	h.streamBox(w, r, h.enter(key), options)
}

func (h *Handler) streamBox(w http.ResponseWriter, r *http.Request, b *box, options string) {
	if b == nil {
		answerError(w, http.StatusNotFound, "nobody asked for this archive")
		return
	}
	defer h.leave(b)
	want := b.want
	if options != "" && len(options) < maxBody {
		if given, err := readChoice([]byte(options)); err == nil && (given.index >= 0 || len(given.names) > 0) {
			want = given
		}
	}
	it, err := h.find(r, b, want, options)
	if err != nil {
		answerFailure(w, r, err)
		return
	}
	w.Header().Set("Content-Type", typeOf(it.name))
	var film io.ReadSeeker
	switch {
	case r.Method == http.MethodHead: // Only the size is wanted.
		film = io.NewSectionReader(nil, 0, it.size)
	case it.unpack == nil:
		serveStored(w, r, it)
		return
	default:
		u, err := h.films.open(r.Context(), filmKey{b, it.name}, *it)
		if err != nil {
			answerFailure(w, r, err)
			return
		}
		defer h.films.leave(u)
		film = u.reader(r.Context())
	}
	http.ServeContent(w, r, "", time.Time{}, film)
}

// find looks into the box, once for all who ask for it.
func (h *Handler) find(r *http.Request, b *box, want choice, options string) (*item, error) {
	key := ""
	if b.kind == "tgz" {
		key = options // It has no list of what is in it; the search ends at the file that is wanted.
	}
	b.mu.Lock()
	list := b.lists[key]
	if list == nil {
		if len(b.lists) == 16 {
			b.mu.Unlock()
			return nil, errTooMuch
		}
		list = &shared[*contents]{discard: func(found *contents) {
			if found.news != nil {
				found.news.close()
			}
		}}
		b.lists[key] = list
	}
	b.mu.Unlock()
	agent := r.UserAgent()
	found, err := list.get(r.Context(), func(ctx context.Context) (*contents, error) {
		if b.kind == "nzb" {
			return h.openNews(ctx, b, agent, want)
		}
		sources := make([]source, len(b.urls))
		for i, address := range b.urls {
			file, err := newWebFile(h.client, agent, address)
			if err != nil {
				return nil, err
			}
			sources[i] = file
		}
		return h.openVolumes(ctx, b.kind, inOrder(sources), "", want)
	})
	if err != nil {
		return nil, err
	}
	it, ok := want.pick(found.items)
	if !ok {
		return nil, errNoFilm
	}
	if it.unpack != nil && it.size/maxGrowth > found.packed {
		return nil, errArchive
	}
	return &it, nil
}

var errNoFilm = errors.New("the film isn't in the archive")

func (h *Handler) openVolumes(ctx context.Context, kind string, volumes []source, password string, want choice) (*contents, error) {
	items, err := h.openArchive(ctx, kind, volumes, password, want)
	if err != nil {
		return nil, err
	}
	found := &contents{items: items}
	for _, it := range items {
		if it.unpack != nil { // Only then the size of the volumes matters.
			sizes, err := prepareAll(ctx, volumes)
			if err != nil {
				return nil, err
			}
			if found.packed, err = totalSize(sizes); err != nil {
				return nil, err
			}
			break
		}
	}
	return found, nil
}

// openNews tries one list of articles after the other.
func (h *Handler) openNews(ctx context.Context, b *box, agent string, want choice) (*contents, error) {
	var providers []*provider
	for _, address := range b.servers {
		p, err := newProvider(address, h.control)
		if err != nil {
			for _, p := range providers {
				p.close()
			}
			return nil, err
		}
		providers = append(providers, p)
	}
	news := newUsenet(providers)
	var err error
	for _, address := range b.urls {
		var found *contents
		if found, err = h.openList(ctx, news, address, agent, want); err == nil {
			found.news = news
			return found, nil
		}
		if ctx.Err() != nil {
			break
		}
	}
	news.close()
	return nil, err
}

func (h *Handler) openList(ctx context.Context, news *usenet, address, agent string, want choice) (*contents, error) {
	entries, password, err := h.fetchList(ctx, address, agent)
	if err != nil {
		return nil, err
	}
	found, err := findRelease(ctx, news, entries)
	if err != nil {
		return nil, err
	}
	sources, err := found.sources(news)
	if err != nil {
		return nil, err
	}
	if found.kind == "video" {
		found.kind = "parts"
	}
	return h.openVolumes(ctx, found.kind, sources, password, want)
}

func (h *Handler) fetchList(ctx context.Context, address, agent string) ([]newsEntry, string, error) {
	ctx, cancel := context.WithTimeout(ctx, listTime)
	defer cancel()
	file, err := newWebFile(h.client, agent, address)
	if err != nil {
		return nil, "", err
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, file.address, nil)
	if err != nil {
		return nil, "", errList
	}
	netguard.Tidy(r.URL)
	if agent != "" {
		r.Header.Set("User-Agent", agent)
	}
	response, err := h.client.Do(r)
	if err != nil {
		return nil, "", withoutAddress(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, "", statusError(response.StatusCode)
	}
	return readList(response.Body)
}

func (h *Handler) keepTidy() {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case now := <-ticker.C:
			h.films.tidy(now)
		case <-h.closed:
			return
		}
	}
}

func (h *Handler) empty(b *box) {
	h.films.dropBox(b)
	b.empty()
}

// empty lets go of what was found out about the box.
func (b *box) empty() {
	b.mu.Lock()
	lists := b.lists
	b.mu.Unlock()
	for _, list := range lists {
		list.forget()
	}
}

// Close ends all unpacking and deletes the films.
func (h *Handler) Close() {
	h.mu.Lock()
	boxes := h.boxes
	if boxes == nil {
		h.mu.Unlock()
		return
	}
	h.boxes = nil
	var idle []*box
	for _, b := range boxes {
		b.dropped = true
		if b.viewers == 0 {
			idle = append(idle, b)
		}
	}
	h.mu.Unlock()
	close(h.closed)
	for _, b := range idle {
		b.empty()
	}
	h.work.Wait()
	h.films.close()
	h.client.CloseIdleConnections()
}

func answerFailure(w http.ResponseWriter, r *http.Request, err error) {
	var status statusError
	switch {
	case r.Context().Err() != nil: // Nobody is there to read it.
	case errors.Is(err, errRoom):
		answerError(w, http.StatusInsufficientStorage, err.Error())
	case errors.Is(err, errMissing), errors.Is(err, errNoFilm), errors.As(err, &status) && (status == 404 || status == 410):
		answerError(w, http.StatusNotFound, err.Error())
	default:
		answerError(w, http.StatusBadGateway, withoutAddress(err).Error())
	}
}

func answerError(w http.ResponseWriter, status int, text string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": text})
}

func typeOf(name string) string {
	switch strings.ToLower(path.Ext(name)) {
	case ".mkv":
		return "video/x-matroska"
	case ".mp4", ".m4v":
		return "video/mp4"
	case ".avi":
		return "video/x-msvideo"
	case ".mov":
		return "video/quicktime"
	case ".webm":
		return "video/webm"
	case ".ts", ".m2ts", ".mts":
		return "video/mp2t"
	case ".mpg", ".mpeg":
		return "video/mpeg"
	}
	return "application/octet-stream"
}
