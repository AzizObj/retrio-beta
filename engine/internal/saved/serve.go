package saved

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"strings"
)

// Route is the first part of every address here.
const Route = "saved"

// The words of a film with many episodes are long.
const largestWish = 16 << 20

// Open tells whether there can be anything at an address, by its parts after the first one.
func Open(parts []string) bool {
	switch {
	case len(parts) == 1:
		_, known := actions[parts[0]]
		return known
	case len(parts) < 2 || !isID(parts[0]):
		return false
	case len(parts) == 2:
		return parts[1] == filmFile || isExtra(parts[1])
	}
	return len(parts) == 5 && parts[1] == "addon" && parts[2] == "meta"
}

// Playable tells whether the player may have what is there.
func Playable(parts []string) bool {
	return len(parts) == 2 && isID(parts[0]) && (parts[1] == filmFile || isExtra(parts[1]) && !isName(parts[1]))
}

// isExtra knows the names of the files beside a film.
func isExtra(name string) bool {
	number, isSubtitle := strings.CutPrefix(name, "sub")
	return isName(name) || isSubtitle && len(number) == 2 && strings.Trim(number, "0123456789abcdef") == ""
}

type order struct {
	ID    string `json:"id"`
	Owner string `json:"owner"`
	Link  string `json:"link"`
	// Empty deletes the films, so it has to be there.
	To *string `json:"to"`
}

// What the page can ask for, by the name in the address.
var actions = map[string]func(m *Manager, body []byte) (any, error){
	"list": func(m *Manager, body []byte) (any, error) {
		one, err := read[order](body)
		if err != nil {
			return nil, err
		}
		return map[string]any{"films": m.List(one.Owner), "room": max(0, m.config.Room()-spareRoom)}, nil
	},
	"add": func(m *Manager, body []byte) (any, error) {
		wish, err := read[Wish](body)
		if err != nil {
			return nil, err
		}
		return m.Add(wish)
	},
	"pause": func(m *Manager, body []byte) (any, error) {
		one, err := read[order](body)
		if err != nil {
			return nil, err
		}
		return struct{}{}, m.Pause(one.ID)
	},
	"resume": func(m *Manager, body []byte) (any, error) {
		one, err := read[order](body)
		if err != nil {
			return nil, err
		}
		return struct{}{}, m.Resume(one.ID, one.Link)
	},
	"remove": func(m *Manager, body []byte) (any, error) {
		one, err := read[order](body)
		if err != nil {
			return nil, err
		}
		return struct{}{}, m.Remove(one.ID)
	},
	"give": func(m *Manager, body []byte) (any, error) {
		one, err := read[order](body)
		if err != nil {
			return nil, err
		}
		if one.To == nil {
			return nil, errWrong
		}
		return struct{}{}, m.Give(one.Owner, *one.To)
	},
	"source": func(m *Manager, body []byte) (any, error) {
		one, err := read[order](body)
		if err != nil {
			return nil, err
		}
		source, err := m.Source(one.ID)
		return map[string]any{"source": source}, err
	},
}

func read[T any](body []byte) (T, error) {
	var value T
	if json.Unmarshal(body, &value) != nil {
		return value, errWrong
	}
	return value, nil
}

// Before answers for the films here and leaves everything else to next.
func (m *Manager) Before(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		parts := strings.Split(strings.Trim(r.URL.EscapedPath(), "/"), "/")
		if parts[0] != Route {
			next.ServeHTTP(w, r)
			return
		}
		parts = parts[1:]
		switch {
		case !Open(parts):
			http.NotFound(w, r)
		case len(parts) == 1:
			m.act(w, r, parts[0])
		case r.Method != http.MethodGet && r.Method != http.MethodHead:
			http.Error(w, "wrong method", http.StatusMethodNotAllowed)
		case len(parts) == 2:
			m.giveFile(w, r, parts[0], parts[1])
		default:
			m.giveMeta(w, r, parts[0], parts[3], parts[4])
		}
	})
}

func (m *Manager) act(w http.ResponseWriter, r *http.Request, name string) {
	if r.Method != http.MethodPost {
		http.Error(w, "wrong method", http.StatusMethodNotAllowed)
		return
	}
	var body json.RawMessage
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, largestWish)).Decode(&body) != nil {
		http.Error(w, errWrong.Error(), http.StatusBadRequest)
		return
	}
	answer, err := actions[name](m, body)
	switch {
	case errors.Is(err, errWrong):
		http.Error(w, err.Error(), http.StatusBadRequest)
	case errors.Is(err, errUnknown):
		http.Error(w, err.Error(), http.StatusNotFound)
	case errors.Is(err, errFull):
		http.Error(w, err.Error(), http.StatusConflict)
	case err != nil:
		http.Error(w, "the disk doesn't take it", http.StatusInsufficientStorage)
	default:
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(answer)
	}
}

// kindOfFile is false for what is not here yet.
func (m *Manager) kindOfFile(id, name string) (string, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r, err := m.find(id)
	if err != nil {
		return "", false
	}
	if name == filmFile {
		return "application/octet-stream", r.State == Ready
	}
	for _, extras := range [][]Extra{r.Pictures, r.Subtitles} {
		for _, one := range extras {
			if one.Key == name {
				return one.Kind, one.Here
			}
		}
	}
	return "", false
}

func (m *Manager) giveFile(w http.ResponseWriter, r *http.Request, id, name string) {
	kind, isHere := m.kindOfFile(id, name)
	if !isHere {
		http.NotFound(w, r)
		return
	}
	file, err := os.Open(m.path(id, name))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", kind)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, r, "", info.ModTime(), file)
}

// giveMeta is the add-on of one film. The app asks it for the words of the film, as it asks any other add-on, and so it
// keeps the place in a film the usual way without the internet too.
func (m *Manager) giveMeta(w http.ResponseWriter, r *http.Request, id, kind, name string) {
	m.mu.Lock()
	_, err := m.find(id)
	m.mu.Unlock()
	if err != nil {
		http.NotFound(w, r)
		return
	}
	data, err := os.ReadFile(m.path(id, metaFile))
	var meta struct {
		ID   string `json:"id"`
		Type string `json:"type"`
	}
	if err != nil || json.Unmarshal(data, &meta) != nil {
		http.NotFound(w, r)
		return
	}
	wantedType, typeErr := url.PathUnescape(kind)
	wantedID, idErr := url.PathUnescape(strings.TrimSuffix(name, ".json"))
	if typeErr != nil || idErr != nil || wantedType != meta.Type || wantedID != meta.ID {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]json.RawMessage{"meta": data})
}
