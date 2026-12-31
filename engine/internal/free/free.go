// Package free is an add-on with films that nobody owns any more. They play at once for somebody who has nothing set up.
// The list is part of the program: nobody is asked for it, and nobody learns who looks at it. Only a film that is played
// comes from the Internet Archive.
package free

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
)

// Path is where the add-on answers.
const Path = "/free"

const (
	shelf    = "free"
	manifest = `{"id":"noir.free","version":"1.0.0","name":"Free films","description":"Classic films that nobody owns any more, from the Internet Archive.",` +
		`"types":["movie"],"idPrefixes":["tt"],"catalogs":[{"type":"movie","id":"` + shelf + `","name":"Free films"}],"resources":["catalog","stream"]}`
	source = "https://archive.org/download/"
)

//go:embed films.json
var list []byte

// A film has the best copy first. Items disappear over there, so most films have a second one from somewhere else.
type film struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Year    int    `json:"year"`
	Minutes int    `json:"minutes"`
	Files   []file `json:"files"`
}

type file struct {
	Height    int    `json:"height"`
	Megabytes int64  `json:"megabytes"`
	Item      string `json:"item"`
	File      string `json:"file"`
}

type card struct {
	ID      string `json:"id"`
	Type    string `json:"type"`
	Name    string `json:"name"`
	Year    string `json:"releaseInfo"`
	Runtime string `json:"runtime"`
	Hints   struct {
		// So the page asks for the copies at once, and not only after somebody has told it about the film.
		Video string `json:"defaultVideoId"`
	} `json:"behaviorHints"`
}

type stream struct {
	URL   string `json:"url"`
	Name  string `json:"name"`
	About string `json:"description"`
	Hints struct {
		Name string `json:"filename"`
		Size int64  `json:"videoSize"`
	} `json:"behaviorHints"`
}

// Films answers for the add-on.
type Films struct {
	shelf   []byte
	streams map[string][]byte
}

// New reads the list once. What it answers never changes while the program runs.
func New() (*Films, error) {
	var films []film
	if err := json.Unmarshal(list, &films); err != nil {
		return nil, err
	}
	cards := make([]card, 0, len(films))
	streams := make(map[string][]byte, len(films))
	for _, f := range films {
		shown := card{ID: f.ID, Type: "movie", Name: f.Name, Year: fmt.Sprint(f.Year), Runtime: fmt.Sprintf("%d min", f.Minutes)}
		shown.Hints.Video = f.ID
		cards = append(cards, shown)
		var found []stream
		for _, copied := range f.Files {
			found = append(found, f.stream(copied))
		}
		answer, err := json.Marshal(map[string][]stream{"streams": found})
		if err != nil {
			return nil, err
		}
		streams[f.ID] = answer
	}
	answer, err := json.Marshal(map[string][]card{"metas": cards})
	return &Films{answer, streams}, err
}

func (f film) stream(copied file) stream {
	quality := fmt.Sprintf("%dp", copied.Height)
	s := stream{URL: source + url.PathEscape(copied.Item) + "/" + escape(copied.File), Name: "Internet Archive\n" + quality}
	// The names over there say little. This one tells which film it is, and how good.
	s.Hints.Name = fmt.Sprintf("%s (%d) %s.mp4", f.Name, f.Year, quality)
	s.Hints.Size = copied.Megabytes * 1e6
	s.About = s.Hints.Name
	return s
}

// A file can be in a folder of its item.
func escape(path string) string {
	parts := strings.Split(path, "/")
	for i, part := range parts {
		parts[i] = url.PathEscape(part)
	}
	return strings.Join(parts, "/")
}

// Before returns a handler that takes what is for the add-on, and leaves the rest to next.
func (f *Films) Before(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == Path || strings.HasPrefix(r.URL.Path, Path+"/") {
			f.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ServeHTTP answers
//
//	GET /free/manifest.json
//	GET /free/catalog/movie/free[/{extra}].json
//	GET /free/stream/movie/{id}.json
func (f *Films) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	answer := f.answer(strings.Split(strings.TrimPrefix(r.URL.Path, Path+"/"), "/"))
	if answer == nil || r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(answer)
}

func (f *Films) answer(parts []string) []byte {
	last, isJSON := strings.CutSuffix(parts[len(parts)-1], ".json")
	switch {
	case !isJSON:
		return nil
	case len(parts) == 1 && last == "manifest":
		return []byte(manifest)
	case len(parts) < 3 || parts[1] != "movie":
		return nil
	case parts[0] == "catalog" && len(parts) == 3 && last == shelf:
		return f.shelf
	case parts[0] == "catalog" && len(parts) == 4 && parts[2] == shelf:
		return []byte(`{"metas":[]}`) // Everything is on the first page.
	case parts[0] == "stream" && len(parts) == 3:
		if answer := f.streams[last]; answer != nil {
			return answer
		}
		return []byte(`{"streams":[]}`)
	}
	return nil
}
