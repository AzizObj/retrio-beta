package free

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"strings"
	"testing"
)

func ask(t *testing.T, method, path string) (int, string) {
	t.Helper()
	films, err := New()
	if err != nil {
		t.Fatal(err)
	}
	answer := httptest.NewRecorder()
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTeapot) })
	films.Before(next).ServeHTTP(answer, httptest.NewRequest(method, path, nil))
	return answer.Code, answer.Body.String()
}

func TestEveryFilmOnTheShelfPlays(t *testing.T) {
	var page struct{ Metas []card }
	_, body := ask(t, http.MethodGet, "/free/catalog/movie/free.json")
	if err := json.Unmarshal([]byte(body), &page); err != nil {
		t.Fatal(err)
	}
	if len(page.Metas) < 20 {
		t.Fatalf("only %d films", len(page.Metas))
	}
	id, seen := regexp.MustCompile(`^tt\d{7,8}$`), map[string]bool{}
	for _, film := range page.Metas {
		if !id.MatchString(film.ID) || seen[film.ID] || film.Name == "" || len(film.Year) != 4 {
			t.Errorf("a wrong card: %+v", film)
		}
		if film.Hints.Video != film.ID {
			t.Errorf("the page of %s asks nobody for its copies", film.ID)
		}
		seen[film.ID] = true
		var answer struct{ Streams []stream }
		_, body := ask(t, http.MethodGet, "/free/stream/movie/"+film.ID+".json")
		if err := json.Unmarshal([]byte(body), &answer); err != nil || len(answer.Streams) == 0 {
			t.Errorf("%s: %v %s", film.Name, err, body)
			continue
		}
		items := map[string]bool{}
		for _, copied := range answer.Streams {
			link, err := url.Parse(copied.URL)
			if err != nil || link.Scheme != "https" || link.Host != "archive.org" || !strings.HasSuffix(link.Path, ".mp4") || strings.Contains(copied.URL, " ") {
				t.Errorf("%s: a wrong link: %v", film.Name, copied.URL)
				continue
			}
			item := strings.Split(link.Path, "/")[2]
			if items[item] {
				t.Errorf("%s: both copies are in %s, and go together", film.Name, item)
			}
			items[item] = true
			if name := copied.Hints.Name; !strings.HasPrefix(name, film.Name+" ("+film.Year+") ") {
				t.Errorf("%s: the name of the file doesn't tell which film it is: %s", film.Name, name)
			}
		}
	}
}

func TestKnowsNothingElse(t *testing.T) {
	for path, want := range map[string]string{
		"/free/stream/movie/tt9999999.json":      `{"streams":[]}`,
		"/free/catalog/movie/free/skip=100.json": `{"metas":[]}`,
	} {
		if code, body := ask(t, http.MethodGet, path); code != http.StatusOK || body != want {
			t.Errorf("%s: %d %s", path, code, body)
		}
	}
	for _, path := range []string{"/free", "/free/", "/free/films.json", "/free/catalog/series/free.json", "/free/catalog/movie/other.json", "/free/stream/movie/tt0056923", "/free/stream/movie/a/b.json", "/free/../films.json"} {
		if code, _ := ask(t, http.MethodGet, path); code != http.StatusNotFound {
			t.Errorf("%s: %d", path, code)
		}
	}
	if code, _ := ask(t, http.MethodPost, "/free/manifest.json"); code != http.StatusNotFound {
		t.Errorf("somebody could write: %d", code)
	}
	if code, _ := ask(t, http.MethodGet, "/freedom/manifest.json"); code != http.StatusTeapot {
		t.Errorf("it took what is not for it: %d", code)
	}
	if code, body := ask(t, http.MethodGet, "/free/manifest.json"); code != http.StatusOK || !json.Valid([]byte(body)) {
		t.Errorf("no manifest: %d %s", code, body)
	}
}
