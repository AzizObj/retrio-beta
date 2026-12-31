package films

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/time/rate"
)

const (
	goodKey = "0123456789abcdef0123456789abcdef"
	badKey  = "ffffffffffffffffffffffffffffffff"
	server  = "https://server.example/v1/films"
)

// world plays TMDB. Nothing goes to the network, and a question to anybody else is a mistake.
type world struct {
	t       *testing.T
	mu      sync.Mutex
	answers map[string]string // By path, with « ar» for the Arabic one and « p2» for the second page.
	asked   []string
	away    bool
	busy    int                      // How many answers are «too many requests».
	slow    map[string]time.Duration // By path.
	broken  map[string]bool          // What is answered with an error.
	served  int                      // How often our own server was asked. It has the answers of TMDB, and wants no key.
}

func (w *world) RoundTrip(r *http.Request) (*http.Response, error) {
	address := "https://" + r.URL.Host + r.URL.Path
	path, isOurs := strings.CutPrefix(address, server)
	path, isTMDB := strings.CutPrefix(path, "https://api.themoviedb.org/3")
	if isOurs == isTMDB || r.URL.Scheme != "https" {
		w.t.Errorf("somebody else is asked: %s", r.URL.Host)
	}
	query := r.URL.Query()
	if isOurs && (query.Has("api_key") || r.Header.Get("Authorization") != "") {
		w.t.Error("our server gets the key of a person")
	}
	if query.Get("language") == "ar" {
		path += " ar"
	}
	if page := query.Get("page"); page != "" && page != "1" {
		path += " p" + page
	}
	w.mu.Lock()
	slow := w.slow[path]
	w.mu.Unlock()
	time.Sleep(slow)
	w.mu.Lock()
	defer w.mu.Unlock()
	w.asked = append(w.asked, path)
	if isOurs {
		w.served++
	}
	say := func(status int, text string) (*http.Response, error) {
		return &http.Response{StatusCode: status, Header: http.Header{"Retry-After": {"1"}},
			Body: io.NopCloser(strings.NewReader(text)), Request: r}, nil
	}
	switch {
	case w.away:
		return nil, errors.New("no way to " + r.URL.String())
	case !isOurs && query.Get("api_key") != goodKey:
		return say(http.StatusUnauthorized, "{}")
	case w.busy > 0:
		w.busy--
		return say(http.StatusTooManyRequests, "{}")
	case w.broken[path]:
		return say(http.StatusInternalServerError, "{}")
	}
	if text, known := w.answers[path]; known {
		return say(http.StatusOK, text)
	}
	return say(http.StatusNotFound, "{}")
}

func (w *world) count() int {
	w.mu.Lock()
	defer w.mu.Unlock()
	return len(w.asked)
}

func (w *world) times(path string) int {
	w.mu.Lock()
	defer w.mu.Unlock()
	return len(slices.DeleteFunc(slices.Clone(w.asked), func(asked string) bool { return asked != path }))
}

func (w *world) set(change func()) {
	w.mu.Lock()
	defer w.mu.Unlock()
	change()
}

// addFilms puts films into the answers: number 5 is «Film 5» with tt0000005.
func (w *world) addFilms(from, to int) (ids []int) {
	for i := from; i <= to; i++ {
		w.answers[fmt.Sprintf("/movie/%d", i)] = fmt.Sprintf(`{"id":%d,"title":"Film %d","imdb_id":"tt%07d","poster_path":"/%d.jpg"}`, i, i, i, i)
		ids = append(ids, i)
	}
	return ids
}

func pageWith(pages int, ids ...int) string {
	var results []string
	for _, id := range ids {
		results = append(results, fmt.Sprintf(`{"id":%d}`, id))
	}
	return fmt.Sprintf(`{"total_pages":%d,"results":[%s]}`, pages, strings.Join(results, ","))
}

func newFilms(t *testing.T, folder string, w *world) *Films {
	t.Helper()
	f := New(folder, make([]byte, 32))
	f.client.Transport = w
	f.server = ""
	f.common = commonKey("")
	t.Cleanup(f.Close)
	return f
}

func newWorld(t *testing.T) *world {
	return &world{t: t, slow: map[string]time.Duration{}, broken: map[string]bool{}, answers: map[string]string{
		"/configuration":  "{}",
		"/find/tt0068646": `{"movie_results":[{"id":238}],"tv_results":[]}`,
		"/movie/238": `{"id":238,"imdb_id":"tt0068646","title":"The Godfather","overview":"The aging patriarch.","runtime":175,
			"poster_path":"/en.jpg","backdrop_path":"/b.jpg","status":"Released","release_date":"1972-03-14","vote_average":8.7,
			"genres":[{"id":18},{"id":80},{"id":99999}],
			"credits":{"cast":[{"name":"Marlon Brando"},{"name":"Al Pacino"}],"crew":[{"name":"Francis Ford Coppola","job":"Director","department":"Directing"},{"name":"Mario Puzo","job":"Novel","department":"Writing"},{"name":"Francis Ford Coppola","job":"Screenplay","department":"Writing"},{"name":"Somebody","job":"Gaffer","department":"Lighting"}]},
			"videos":{"results":[{"key":"clip","site":"YouTube","type":"Clip"},{"key":"fan","site":"YouTube","type":"Trailer"},{"key":"theirs","site":"YouTube","type":"Trailer","official":true}]},
			"images":{"posters":[{"file_path":"/en.jpg","iso_639_1":"en","width":2000,"height":3000},{"file_path":"/ar.jpg","iso_639_1":"ar","width":2000,"height":3000}],"logos":[{"file_path":"/ar.png","iso_639_1":"ar"},{"file_path":"/l.svg","iso_639_1":"en"},{"file_path":"/x.png","iso_639_1":null},{"file_path":"/l.png","iso_639_1":"en"}]},
			"translations":{"translations":[{"iso_639_1":"ar","data":{"overview":""}},{"iso_639_1":"ar","data":{"title":"العراب","overview":"زعيم كبير في السن."}}]}}`,

		"/find/tt1000000": `{"movie_results":[],"tv_results":[{"id":7}]}`,
		"/tv/7": `{"id":7,"name":"A Series","overview":"English.","poster_path":"/s.jpg","first_air_date":"2020-01-01","last_air_date":"2021-01-08",
			"status":"Ended","origin_country":["US"],"seasons":[{"season_number":0,"episode_count":1},{"season_number":1,"episode_count":2},{"season_number":2,"episode_count":1},{"season_number":3,"episode_count":0}],"external_ids":{"imdb_id":"tt1000000"},
			"season/0":{"episodes":[{"season_number":0,"episode_number":1,"name":"Behind","air_date":"2019-12-01"}]},
			"season/1":{"episodes":[
				{"season_number":1,"episode_number":1,"name":"One","overview":"First.","air_date":"2020-01-01","still_path":"/1.jpg"},
				{"season_number":1,"episode_number":2,"name":"Two","overview":"Second.","air_date":"2020-01-08"},
				{"season_number":1,"episode_number":2,"name":"Two again","air_date":"2020-01-08"}]},
			"season/2":{"episodes":[{"season_number":2,"episode_number":1,"name":"Three","overview":"Third.","air_date":null}]}}`,
		"/tv/7 ar": `{"season/0":{"episodes":[]},"season/1":{"episodes":[
			{"season_number":1,"episode_number":1,"name":"الأولى","overview":"نص الأولى.","air_date":"2020-01-01"},
			{"season_number":1,"episode_number":2,"name":"الحلقة 2","overview":"نص الثانية.","air_date":"2020-01-08"}]},
			"season/2":{"episodes":[]}}`,
	}}
}

func call(f *Films, method, path, body string) *httptest.ResponseRecorder {
	answer := httptest.NewRecorder()
	f.ServeHTTP(answer, httptest.NewRequest(method, path, strings.NewReader(body)))
	return answer
}

func enter(t *testing.T, f *Films) {
	t.Helper()
	if answer := call(f, http.MethodPost, "/films/key", `{"key":"`+goodKey+`"}`); answer.Code != http.StatusNoContent {
		t.Fatalf("a good key is answered with %d: %s", answer.Code, answer.Body)
	}
}

func read(t *testing.T, f *Films, path string) map[string]any {
	t.Helper()
	answer := call(f, http.MethodGet, path, "")
	if answer.Code != http.StatusOK {
		t.Fatalf("%s is answered with %d: %s", path, answer.Code, answer.Body)
	}
	var read map[string]any
	if err := json.Unmarshal(answer.Body.Bytes(), &read); err != nil {
		t.Fatal(err)
	}
	return read
}

// idsOf are the titles of a list, in its order.
func idsOf(t *testing.T, f *Films, path string) []string {
	t.Helper()
	ids := []string{}
	for _, meta := range read(t, f, path)["metas"].([]any) {
		ids = append(ids, meta.(map[string]any)["id"].(string))
	}
	return ids
}

func numbered(from, to int) (ids []string) {
	for i := from; i <= to; i++ {
		ids = append(ids, fmt.Sprintf("tt%07d", i))
	}
	return ids
}

// grow makes everything on the disk older.
func grow(t *testing.T, f *Films, by time.Duration) {
	t.Helper()
	files, err := os.ReadDir(f.store.folder)
	if err != nil {
		t.Fatal(err)
	}
	for _, file := range files {
		path := f.store.folder + "/" + file.Name()
		if err := os.Chtimes(path, time.Now().Add(-by), time.Now().Add(-by)); err != nil {
			t.Fatal(err)
		}
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, l := range f.open {
		l.born = l.born.Add(-by)
	}
}

func TestAKeyIsTriedKeptAndNeverGivenBack(t *testing.T) {
	folder, w := t.TempDir(), newWorld(t)
	f := newFilms(t, folder, w)
	for _, wrong := range []string{badKey, "short", goodKey + "&x=1", "a.b.c"} {
		if answer := call(f, http.MethodPost, "/films/key", `{"key":"`+wrong+`"}`); answer.Code != http.StatusUnprocessableEntity {
			t.Errorf("the wrong key %q is answered with %d", wrong, answer.Code)
		}
	}
	w.set(func() { w.away = true })
	answer := call(f, http.MethodPost, "/films/key", `{"key":"`+goodKey+`"}`)
	if answer.Code != http.StatusBadGateway || strings.Contains(answer.Body.String(), goodKey) {
		t.Errorf("without a network the answer is %d %s", answer.Code, answer.Body)
	}
	w.set(func() { w.away = false })
	if read(t, f, "/films")["ready"] != false {
		t.Error("a key that failed was kept")
	}
	enter(t, f)
	if saved, err := os.ReadFile(f.key.path); err != nil || strings.Contains(string(saved), goodKey) {
		t.Errorf("the key lies open on the disk, or not at all: %v", err)
	}
	again := newFilms(t, folder, w)
	if text := call(again, http.MethodGet, "/films", "").Body.String(); !strings.Contains(text, `"ready":true`) || strings.Contains(text, goodKey) {
		t.Errorf("after a new start the app hears %s", text)
	}
	if answer := call(again, http.MethodPost, "/films/key", `{"key":""}`); answer.Code != http.StatusNoContent {
		t.Errorf("forgetting is answered with %d", answer.Code)
	}
	if newFilms(t, folder, w).key.get() != "" {
		t.Error("the key is still there")
	}
}

// The app keeps an empty list, and asks again after an error.
func TestWithoutAKeyThereIsAnErrorAndNobodyIsAsked(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	for _, path := range []string{
		"/films/ar/meta/movie/tt0068646.json", "/films/ar/catalog/movie/top.json", "/films/en/catalog/movie/top/search=a%20b.json",
		"/films/en/feed.json", "/films/en/catalog/series/last-videos/lastVideosIds=tt1000000.json",
	} {
		if answer := call(f, http.MethodGet, path, ""); answer.Code != http.StatusForbidden {
			t.Errorf("%s is answered with %d %s", path, answer.Code, answer.Body)
		}
	}
	if w.count() != 0 {
		t.Errorf("somebody was asked: %v", w.asked)
	}
}

func TestTheWholePageOfAFilmIsFromTMDB(t *testing.T) {
	f := newFilms(t, t.TempDir(), newWorld(t))
	enter(t, f)
	meta := read(t, f, "/films/ar/meta/movie/tt0068646.json")["meta"].(map[string]any)
	for name, want := range map[string]any{
		"id": "tt0068646", "type": "movie", "name": "The Godfather", "description": "زعيم كبير في السن.", "releaseInfo": "1972",
		"poster": "https://image.tmdb.org/t/p/w500/en.jpg", "logo": "https://image.tmdb.org/t/p/w500/l.png", "runtime": "175 min",
		"background": "https://image.tmdb.org/t/p/w1280/b.jpg", "released": "1972-03-14T00:00:00.000Z",
		"imdbRating": nil, "videos": nil, // TMDB has another score, and it isn't shown as that of IMDb.
	} {
		if meta[name] != want {
			t.Errorf("%s is %v and should be %v", name, meta[name], want)
		}
	}
	if hints := meta["behaviorHints"].(map[string]any); hints["defaultVideoId"] != "tt0068646" {
		t.Errorf("the hints are %v", hints)
	}
	if got := fmt.Sprint(meta["genres"], meta["trailers"]); got != "[Drama Crime] [map[source:theirs type:Trailer]]" {
		t.Errorf("the genres and the trailer are %s", got)
	}
	var links []string
	for _, link := range meta["links"].([]any) {
		link := link.(map[string]any)
		links = append(links, fmt.Sprint(link["category"], "|", link["name"], "|", link["url"]))
	}
	want := []string{
		"share|The Godfather|https://www.themoviedb.org/movie/238",
		"Cast|Marlon Brando|stremio:///search?search=Marlon%20Brando", "Cast|Al Pacino|stremio:///search?search=Al%20Pacino",
		"Directors|Francis Ford Coppola|stremio:///search?search=Francis%20Ford%20Coppola",
		"Writers|Mario Puzo|stremio:///search?search=Mario%20Puzo", "Writers|Francis Ford Coppola|stremio:///search?search=Francis%20Ford%20Coppola",
	}
	if !slices.Equal(links, want) {
		t.Errorf("the links are\n%s", strings.Join(links, "\n"))
	}
	if english := read(t, f, "/films/en/meta/movie/tt0068646.json")["meta"].(map[string]any); english["description"] != "The aging patriarch." {
		t.Errorf("in English it says %v", english["description"])
	}
}

func TestANameKeepsItsSignsInALink(t *testing.T) {
	links := title{Cast: []string{`Tom & "Jerry" +1`}}.links("movie")
	at, err := url.Parse(links[1]["url"])
	if err != nil || at.Query().Get("search") != `Tom & "Jerry" +1` {
		t.Errorf("the link is %v", links[1])
	}
}

func TestASeriesHasItsEpisodesFromTMDB(t *testing.T) {
	f := newFilms(t, t.TempDir(), newWorld(t))
	enter(t, f)
	meta := read(t, f, "/films/ar/meta/series/tt1000000.json")["meta"].(map[string]any)
	if meta["name"] != "A Series" || meta["releaseInfo"] != "2020–2021" || meta["behaviorHints"].(map[string]any)["defaultVideoId"] != nil {
		t.Errorf("the series is %v", meta)
	}
	var got []string
	for _, video := range meta["videos"].([]any) {
		video := video.(map[string]any)
		got = append(got, fmt.Sprint(video["id"], "|", video["season"], "|", video["episode"], "|", video["name"], "|", video["overview"], "|", video["released"], "|", video["thumbnail"]))
	}
	want := []string{
		"tt1000000:0:1|0|1|Behind|<nil>|2019-12-02T02:00:00.000Z|<nil>",
		"tt1000000:1:1|1|1|الأولى|نص الأولى.|2020-01-02T02:00:00.000Z|https://image.tmdb.org/t/p/w780/1.jpg",
		"tt1000000:1:2|1|2|Two|نص الثانية.|2020-01-09T02:00:00.000Z|<nil>",
		"tt1000000:2:1|2|1|Three|Third.|<nil>|<nil>",
	}
	if !slices.Equal(got, want) {
		t.Errorf("the episodes are\n%s", strings.Join(got, "\n"))
	}
	english := read(t, f, "/films/en/meta/series/tt1000000.json")["meta"].(map[string]any)["videos"].([]any)
	if name := english[1].(map[string]any)["name"]; name != "One" {
		t.Errorf("the Arabic words came into the English list: %v", name)
	}
}

// Every mark after a hole would be on another episode.
func TestAListOfEpisodesNeverHasAHole(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	whole := w.answers["/tv/7"]
	w.answers["/tv/7"] = strings.Replace(whole, `"season/1"`, `"season/one"`, 1)
	path := "/films/en/meta/series/tt1000000.json"
	if answer := call(f, http.MethodGet, path, ""); answer.Code != http.StatusBadGateway {
		t.Fatalf("a series without its first season is answered with %d", answer.Code)
	}
	w.set(func() { w.answers["/tv/7"] = whole })
	if videos := read(t, f, path)["meta"].(map[string]any)["videos"].([]any); len(videos) != 4 {
		t.Errorf("the hole was kept: %v", videos)
	}
}

func TestASeasonThatIsGoneIsNotAskedForEver(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	read(t, f, "/films/en/names/series/tt1000000.json") // Now the seasons are known.
	w.set(func() {
		w.answers["/tv/7"] = strings.NewReplacer(`"season/2"`, `"gone"`, `"season_number":2,"episode_count":1`, `"season_number":2,"episode_count":0`).Replace(w.answers["/tv/7"])
	})
	if videos := read(t, f, "/films/en/meta/series/tt1000000.json")["meta"].(map[string]any)["videos"].([]any); len(videos) != 3 {
		t.Errorf("the episodes are %v", videos)
	}
}

func TestALongSeriesIsAskedInParts(t *testing.T) {
	w := newWorld(t)
	var seasons, episodes []string
	for i := 1; i <= 45; i++ {
		seasons = append(seasons, fmt.Sprintf(`{"season_number":%d,"episode_count":1}`, i))
		episodes = append(episodes, fmt.Sprintf(`"season/%d":{"episodes":[{"season_number":%d,"episode_number":1,"name":"E"}]}`, i, i))
	}
	w.answers["/tv/7"] = `{"id":7,"name":"Long","poster_path":"/s.jpg","seasons":[` + strings.Join(seasons, ",") + `],` + strings.Join(episodes, ",") + `}`
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	if videos := read(t, f, "/films/en/meta/series/tt1000000.json")["meta"].(map[string]any)["videos"].([]any); len(videos) != 45 {
		t.Errorf("there are %d episodes", len(videos))
	}
	if asked := w.times("/tv/7"); asked != 4 { // The series, and three times twenty seasons.
		t.Errorf("TMDB was asked %d times", asked)
	}
}

func TestAnEpisodeIsOutOnlyWhenItCanBeWatched(t *testing.T) {
	for name, c := range map[string]struct {
		about string
		want  string
	}{
		"in the evening of America": {`{"origin_country":["US"],"networks":[{"id":49}]}`, "2024-03-02T02:00:00.000Z"},
		"for the whole world":       {`{"origin_country":["US"],"networks":[{"id":213}]}`, "2024-03-01T08:00:00.000Z"},
		"late in Japan":             {`{"origin_country":["JP"]}`, "2024-03-01T17:00:00.000Z"},
		"in Saudi Arabia":           {`{"origin_country":["SA"]}`, "2024-03-01T18:00:00.000Z"},
		"in a country without name": {`{"origin_country":["XX"]}`, "2024-03-01T21:00:00.000Z"},
		"nowhere":                   {`{}`, "2024-03-01T21:00:00.000Z"},
	} {
		var about answerTitle
		if err := json.Unmarshal([]byte(c.about), &about); err != nil {
			t.Fatal(err)
		}
		if got := moment("2024-03-01", about.evening()); got != c.want {
			t.Errorf("%s: %s", name, got)
		}
	}
	if moment("", 0) != "" || moment("soon", 3) != "" {
		t.Error("an episode without a day has one")
	}
}

func TestAListGoesOnWhereItEnded(t *testing.T) {
	w := newWorld(t)
	w.addFilms(1, 60)
	ids := func(from, to int) (ids []int) {
		for i := from; i <= to; i++ {
			ids = append(ids, i)
		}
		return ids
	}
	w.answers["/movie/3"] = `{"id":3,"title":"No number at IMDb","poster_path":"/3.jpg"}`
	w.answers["/movie/4"] = `{"id":4,"title":"No poster","imdb_id":"tt0000004"}`
	delete(w.answers, "/movie/5") // TMDB took it away.
	w.broken["/movie/6"] = true
	w.answers["/discover/movie"] = pageWith(3, ids(1, 20)...)
	w.answers["/discover/movie p2"] = pageWith(3, ids(15, 34)...) // The list moved meanwhile.
	w.answers["/discover/movie p3"] = pageWith(3, ids(35, 45)...)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	first := idsOf(t, f, "/films/en/catalog/movie/top.json")
	if want := slices.Concat(numbered(1, 2), numbered(7, 24)); !slices.Equal(first, want) {
		t.Errorf("the first page is %v", first)
	}
	if second := idsOf(t, f, "/films/en/catalog/movie/top/skip=20.json"); !slices.Equal(second, numbered(25, 44)) {
		t.Errorf("the second page is %v", second)
	}
	if odd := idsOf(t, f, "/films/en/catalog/movie/top/skip=33.json"); !slices.Equal(odd, numbered(38, 45)) {
		t.Errorf("from the 33rd on it has %v", odd)
	}
	for _, skip := range []string{"41", "2001", "-1"} {
		if end := idsOf(t, f, "/films/en/catalog/movie/top/skip="+skip+".json"); len(end) != 0 {
			t.Errorf("after the end, at %s, there is %v", skip, end)
		}
	}
}

// An empty page would tell the app that the list ends there.
func TestAPageThatCannotBeUsedDoesNotEndTheList(t *testing.T) {
	w := newWorld(t)
	w.addFilms(1, 7)
	w.answers["/discover/movie"] = pageWith(9, 901)
	for i := 2; i <= 8; i++ {
		w.answers[fmt.Sprintf("/discover/movie p%d", i)] = pageWith(9, 900+i)
	}
	w.answers["/discover/movie p9"] = pageWith(9, 7)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	if ids := idsOf(t, f, "/films/en/catalog/movie/top.json"); !slices.Equal(ids, numbered(7, 7)) {
		t.Errorf("the list is %v", ids)
	}
}

func TestAListWithMostTitlesMissingIsAnError(t *testing.T) {
	w := newWorld(t)
	ids := w.addFilms(1, 6)
	w.answers["/discover/movie"] = pageWith(1, ids...)
	for _, i := range []int{1, 2, 3, 4} {
		w.broken[fmt.Sprintf("/movie/%d", i)] = true
	}
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	if answer := call(f, http.MethodGet, "/films/en/catalog/movie/top.json", ""); answer.Code != http.StatusBadGateway {
		t.Errorf("a list of two instead of six is answered with %d", answer.Code)
	}
	w.set(func() { clear(w.broken) })
	if got := idsOf(t, f, "/films/en/catalog/movie/top.json"); len(got) != 6 {
		t.Errorf("then it has %v", got)
	}
}

func TestTheQuestionsForTheLists(t *testing.T) {
	for path, want := range map[string]string{
		"movie top":                        "/discover/movie?include_adult=false&sort_by=popularity.desc&vote_count.gte=100",
		"movie top genre=Sci-Fi":           "/discover/movie?include_adult=false&sort_by=popularity.desc&vote_count.gte=100&with_genres=878",
		"movie year genre=2025":            "/discover/movie?include_adult=false&primary_release_year=2025&sort_by=popularity.desc&vote_count.gte=10",
		"series year genre=2025":           "/discover/tv?first_air_date_year=2025&include_adult=false&sort_by=popularity.desc&vote_count.gte=10&without_genres=10763%2C10764%2C10766%2C10767",
		"series top genre=Reality-TV":      "/discover/tv?include_adult=false&sort_by=popularity.desc&vote_count.gte=50&with_genres=10764",
		"movie imdbRating":                 "/discover/movie?include_adult=false&sort_by=popularity.desc&vote_average.gte=7.5&vote_count.gte=500",
		"series top search=the%20%20wire ": "/search/tv?include_adult=false&query=the++wire",
		"movie top genre=Sport":            "",
		"movie year genre=soon":            "",
		"movie year":                       "",
		"movie other":                      "",
		"movie imdbRating search=a":        "",
	} {
		part := append(strings.Split(path, " "), "")
		extra, err := url.ParseQuery(part[2])
		if err != nil {
			t.Fatal(err)
		}
		q, err := questionOf(part[0], part[1], extra)
		got := q.path + "?" + q.query.Encode()
		if want == "" && !errors.Is(err, errNotHere) || want != "" && got != want {
			t.Errorf("%s asks %s, %v", path, got, err)
		}
	}
}

func TestASearchFindsNamesPeopleAndNumbers(t *testing.T) {
	w := newWorld(t)
	w.addFilms(1, 9)
	w.answers["/search/movie"] = pageWith(1, 1, 2, 238)
	w.answers["/search/person"] = `{"results":[{"id":50,"name":"Al Pacinello"},{"id":51,"name":"Al Pacino"}]}`
	w.answers["/person/51/movie_credits"] = `{"cast":[{"id":9,"vote_count":5,"character":"Tony"},{"id":8,"vote_count":900,"character":"Self - Guest"},{"id":238,"vote_count":700,"character":"Michael"}],
		"crew":[{"id":7,"vote_count":50,"job":"Director"},{"id":6,"vote_count":999,"job":"Thanks"},{"id":9,"vote_count":5,"job":"Writer"}]}`
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	search := func(text string) []string {
		return idsOf(t, f, "/films/en/catalog/movie/top/search="+url.PathEscape(text)+".json")
	}
	if got, want := search("al pacino"), []string{"tt0068646", "tt0000007", "tt0000009", "tt0000001", "tt0000002"}; !slices.Equal(got, want) {
		t.Errorf("for a person there is %v", got)
	}
	if got, want := search("العراب"), []string{"tt0000001", "tt0000002", "tt0068646"}; !slices.Equal(got, want) {
		t.Errorf("for an Arabic name there is %v", got)
	}
	if got := search("tt0068646"); !slices.Equal(got, []string{"tt0068646"}) {
		t.Errorf("for a number there is %v", got)
	}
	if got := search("tt0000404"); len(got) != 0 {
		t.Errorf("for an unknown number there is %v", got)
	}
	w.set(func() { w.answers["/search/movie"] = pageWith(0) })
	if got := search("nothing"); len(got) != 0 {
		t.Errorf("for nothing there is %v", got)
	}
	w.set(func() { w.broken["/search/movie"] = true })
	if answer := call(f, http.MethodGet, "/films/en/catalog/movie/top/search=trouble.json", ""); answer.Code != http.StatusBadGateway {
		t.Errorf("a search that failed is answered with %d", answer.Code)
	}
}

func TestTheNewestEpisodesOfManySeries(t *testing.T) {
	w := newWorld(t)
	w.answers["/find/tt1000009"] = `{"tv_results":[{"id":9}]}`
	w.broken["/tv/9"] = true
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	for _, path := range []string{"last-videos/lastVideosIds=", "calendar-videos/calendarVideosIds="} {
		answer := read(t, f, "/films/ar/catalog/series/"+path+"tt1000000%2Ckitsu%3A1%2Ctt0000404%2Ctt1000009%2Ctt1000000.json")
		shows := answer["metasDetailed"].([]any)
		if len(shows) != 1 {
			t.Fatalf("%s: there are %v", path, shows)
		}
		var ids []string
		for _, video := range shows[0].(map[string]any)["videos"].([]any) {
			ids = append(ids, video.(map[string]any)["id"].(string))
		}
		if !slices.Equal(ids, []string{"tt1000000:1:1", "tt1000000:1:2", "tt1000000:2:1"}) {
			t.Errorf("%s: the episodes are %v", path, ids)
		}
	}
	if answer := call(f, http.MethodGet, "/films/ar/catalog/series/last-videos/lastVideosIds=tt1000009.json", ""); answer.Code != http.StatusBadGateway {
		t.Errorf("if TMDB tells nothing the answer is %d", answer.Code)
	}
}

func TestTheFeedHasEveryNameOnce(t *testing.T) {
	w := newWorld(t)
	w.answers["/discover/movie"] = `{"results":[{"id":1,"title":"Heat","release_date":"1995-12-15","poster_path":"/h.jpg","vote_count":7000}]}`
	w.answers["/discover/tv"] = `{"results":[{"id":1,"name":"The Wire","first_air_date":"2002-06-02","vote_count":2000}]}`
	for i := 2; i <= feedPages; i++ {
		w.answers[fmt.Sprintf("/discover/movie p%d", i)], w.answers[fmt.Sprintf("/discover/tv p%d", i)] = "{}", "{}"
	}
	f := newFilms(t, t.TempDir(), w)
	f.quiet, f.limit = rate.NewLimiter(rate.Inf, 1), rate.NewLimiter(rate.Inf, 1)
	enter(t, f)
	want := `[{"id":"tmdb:1","type":"movie","name":"Heat","releaseInfo":"1995","poster":"https://image.tmdb.org/t/p/w185/h.jpg","popularity":7000},` +
		`{"id":"tmdb:1","type":"series","name":"The Wire","releaseInfo":"2002","poster":"","popularity":2000}]`
	for range 2 {
		if got := strings.TrimSpace(call(f, http.MethodGet, "/films/en/feed.json", "").Body.String()); got != want {
			t.Errorf("the feed is %s", got)
		}
	}
	if asked := w.count(); asked != 1+4*feedPages {
		t.Errorf("TMDB was asked %d times", asked)
	}
}

func TestWhatWasSeenIsThereWithoutAConnection(t *testing.T) {
	w := newWorld(t)
	w.answers["/discover/movie"] = pageWith(1, w.addFilms(1, 3)...)
	folder := t.TempDir()
	f := newFilms(t, folder, w)
	enter(t, f)
	paths := []string{"/films/ar/meta/movie/tt0068646.json", "/films/ar/meta/series/tt1000000.json", "/films/ar/catalog/movie/top.json"}
	before := map[string]string{}
	for _, path := range paths {
		before[path] = call(f, http.MethodGet, path, "").Body.String()
	}
	for name, trouble := range map[string]func(f *Films){
		"no connection": func(*Films) { w.set(func() { w.away = true }) },
		"no key":        func(f *Films) { f.key.text = "" },
		"a refused key": func(f *Films) { f.key.refuse(f.key.get()) },
	} {
		later := newFilms(t, folder, w)
		grow(t, later, 60*24*time.Hour)
		trouble(later)
		for _, path := range paths {
			if got := call(later, http.MethodGet, path, "").Body.String(); got != before[path] {
				t.Errorf("%s: %s is now %s", name, path, got)
			}
		}
		w.set(func() { w.away = false })
	}
	grow(t, f, oldest+time.Hour)
	w.set(func() { w.away = true })
	if answer := call(newFilms(t, folder, w), http.MethodGet, paths[0], ""); answer.Code != http.StatusBadGateway {
		t.Errorf("after more than half a year the answer is %d", answer.Code)
	}
}

func TestTheFirstAnswerAfterAnOutageOpensTheWayForAll(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	const film, series = "/films/en/meta/movie/tt0068646.json", "/films/en/meta/series/tt1000000.json"
	status := func(path string) int { return call(f, http.MethodGet, path, "").Code }
	w.set(func() { w.away = true })
	before := w.count()
	for range 5 {
		if got := status(film); got != http.StatusBadGateway {
			t.Fatalf("without TMDB a page is answered with %d", got)
		}
	}
	if asked := w.count() - before; asked != 1 {
		t.Errorf("TMDB was asked %d times while it was out of reach", asked)
	}
	w.set(func() { w.away = false })
	if got := status(film); got != http.StatusBadGateway {
		t.Errorf("a moment after it, a page is answered with %d", got)
	}
	later := func() {
		f.away.mu.Lock()
		defer f.away.mu.Unlock()
		f.away.next = time.Time{}
	}
	later()
	for _, path := range []string{film, series} {
		if got := status(path); got != http.StatusOK {
			t.Errorf("after it came back, %s is answered with %d", path, got)
		}
	}
}

func TestAPageThatAsksForManyThingsComesWholeAfterAnOutage(t *testing.T) {
	w := newWorld(t)
	w.answers["/discover/movie"] = pageWith(1, w.addFilms(1, 20)...)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	paths := []string{"/films/en/catalog/movie/top.json", "/films/ar/meta/series/tt1000000.json", "/films/en/meta/movie/tt0068646.json", "/films/en/names/movie/tt0068646.json"}
	f.away.hears(true)
	f.away.next = time.Time{}
	var all sync.WaitGroup
	for _, path := range paths {
		all.Go(func() {
			answer := call(f, http.MethodGet, path, "")
			if answer.Code != http.StatusOK || strings.Contains(answer.Body.String(), `"missed":["`) {
				t.Errorf("%s is answered with %d", path, answer.Code)
			}
		})
	}
	all.Wait()
	if got := len(idsOf(t, f, paths[0])); got != 20 {
		t.Errorf("the list has %d titles", got)
	}
}

func TestTheOneThatLooksCanLeave(t *testing.T) {
	var a away
	a.hears(true)
	if _, err := a.enter(t.Context()); !errors.Is(err, errAway) || !a.isQuiet() {
		t.Fatalf("a moment after an outage somebody hears %v", err)
	}
	a.next = time.Time{}
	leave, err := a.enter(t.Context())
	if err != nil || a.isQuiet() {
		t.Fatalf("nobody may look: %v", err)
	}
	gone, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := a.enter(gone); !errors.Is(err, context.Canceled) {
		t.Errorf("somebody who has left hears %v", err)
	}
	next := make(chan error, 1)
	go func() {
		leave, err := a.enter(t.Context())
		if err == nil {
			a.hears(false)
			leave()
		}
		next <- err
	}()
	leave() // Without an answer, so the next one looks.
	if err := <-next; err != nil {
		t.Errorf("the next one hears %v", err)
	}
	if _, err := a.enter(t.Context()); err != nil {
		t.Errorf("after it came back somebody hears %v", err)
	}
}

func TestANewKeyEndsTheQuiet(t *testing.T) {
	f := newFilms(t, t.TempDir(), newWorld(t))
	f.away.hears(true)
	enter(t, f)
	read(t, f, "/films/en/meta/movie/tt0068646.json")
}

func TestAListThatSomebodyReadsStaysOpen(t *testing.T) {
	f := newFilms(t, t.TempDir(), newWorld(t))
	read := f.list("read", true)
	for i := range 3 * maxLists {
		f.list(fmt.Sprint(i), true)
		if f.list("read", false) != read {
			t.Fatalf("after %d others the list begins again", i)
		}
	}
	if len(f.open) > maxLists {
		t.Errorf("%d lists are open", len(f.open))
	}
}

func TestAnOldAnswerIsGivenIfTheNewOneIsSlow(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	w.answers["/tv/7"] = strings.Replace(w.answers["/tv/7"], `"Ended"`, `"Returning Series"`, 1)
	path := "/films/en/meta/series/tt1000000.json"
	read(t, f, path)
	grow(t, f, 24*time.Hour)
	w.set(func() { w.slow["/tv/7"] = patience + 2*time.Second })
	start := time.Now()
	read(t, f, path)
	if took := time.Since(start); took > 2*patience+time.Second {
		t.Errorf("the page came after %s", took)
	}
}

func TestAnArabicWorkHasItsOwnName(t *testing.T) {
	for _, c := range []struct{ language, own, want string }{{"ar", "باب الحديد", "باب الحديد"}, {"ja", "七人の侍", ""}, {"ar", "Cairo Station", ""}} {
		a := answerTitle{Title: "Cairo Station", OriginalTitle: c.own, OriginalLanguage: c.language}
		if got := a.title("movie").Names["ar"]; got != c.want {
			t.Errorf("%s has the Arabic name %q", c.own, got)
		}
	}
}

func TestTheNamesOfAnotherLanguageAreAskedApart(t *testing.T) {
	f := newFilms(t, t.TempDir(), newWorld(t))
	enter(t, f)
	words := read(t, f, "/films/ar/names/movie/tt0068646,tt0000404.json")
	names, posters, texts := words["names"].(map[string]any), words["posters"].(map[string]any), words["texts"].(map[string]any)
	if len(names) != 1 || names["tt0068646"] != "العراب" {
		t.Errorf("the names are %v", names)
	}
	if len(posters) != 1 || posters["tt0068646"] != "https://image.tmdb.org/t/p/w500/ar.jpg" {
		t.Errorf("the posters are %v", posters)
	}
	if text, _ := texts["tt0068646"].(string); len(texts) != 1 || text == "" {
		t.Errorf("the texts are %v", texts)
	}
	if names := read(t, f, "/films/ar/names/series/tt1000000.json")["names"].(map[string]any); len(names) != 0 {
		t.Errorf("a series without an Arabic name has %v", names)
	}
	// A library from before has the addresses of pictures that nobody is asked for any more.
	english := read(t, f, "/films/en/names/movie/tt0068646.json")
	if name := english["names"].(map[string]any)["tt0068646"]; name != "The Godfather" {
		t.Errorf("the English name is %v", name)
	}
	if poster, _ := english["posters"].(map[string]any)["tt0068646"].(string); !strings.HasPrefix(poster, "https://image.tmdb.org/t/p/w500/") || strings.HasSuffix(poster, "/ar.jpg") {
		t.Errorf("the English poster is %q", poster)
	}
}

func TestOnlyAPosterLikeTheOthersIsTaken(t *testing.T) {
	good, small := poster{"/good.jpg", "ar", 1000, 1500}, poster{"/small.jpg", "ar", 400, 600}
	english, wide, tall := poster{"/en.jpg", "en", 2000, 3000}, poster{"/wide.jpg", "ar", 1500, 1500}, poster{"/tall.jpg", "ar", 1000, 2000}
	for _, c := range []struct {
		have []poster
		want string
	}{
		{nil, ""},
		{[]poster{english}, ""},
		{[]poster{small, wide, tall, {"/none.jpg", "ar", 1000, 0}}, ""},
		{[]poster{english, small, wide, tall, good}, "/good.jpg"},
		{[]poster{{"/liked.jpg", "ar", 1000, 1426}, good}, "/liked.jpg"},
	} {
		var a answerTitle
		a.Images.Posters = c.have
		if got := a.poster("ar"); got != c.want {
			t.Errorf("of %v it takes %q", c.have, got)
		}
	}
}

func TestASmallPictureGivesItsPlaceToALargeOne(t *testing.T) {
	en := "en"
	small, words, square := backdrop{"/b.jpg", nil, 1280, 720}, backdrop{"/words.jpg", &en, 3840, 2160}, backdrop{"/square.jpg", nil, 2000, 2000}
	large, next := backdrop{"/large.jpg", nil, 3840, 2160}, backdrop{"/next.jpg", nil, 3840, 2160}
	for _, c := range []struct {
		all  []backdrop
		want string
	}{
		{nil, "/b.jpg"},
		{[]backdrop{small, words, square}, "/b.jpg"},
		{[]backdrop{words, square, small, large, next}, "/large.jpg"},
		{[]backdrop{large, {"/b.jpg", nil, 1920, 1080}}, "/b.jpg"},
	} {
		a := answerTitle{Backdrop: "/b.jpg"}
		a.Images.Backdrops = c.all
		if got := a.backdrop(); got != c.want {
			t.Errorf("of %v it takes %s and not %s", c.all, got, c.want)
		}
	}
}

func TestStrangeQuestionsReachNobody(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	before := w.count()
	for _, path := range []string{
		"/films/ar/meta/movie/..%2F..%2Faccount.json", "/films/ar/meta/movie/tt1%3Fapi_key=1.json", "/films/ar/meta/movie/238.json",
		"/films/fr/meta/movie/tt0068646.json", "/films/ar/meta/person/tt0068646.json", "/films/ar/meta/movie/tt0068646",
		"/films/ar/meta/movie/tt0068646/more.json", "/films/fr/feed.json", "/films/ar/feed", "/films/ar/feed/more.json",
		"/films/ar/catalog/movie/last-videos.json", "/films/ar/catalog/movie/last-videos/lastVideosIds=tt0068646.json",
		"/films/ar/catalog/series/last-videos.json", "/films/ar/catalog/series/last-videos/lastVideosIds=" + strings.Join(numbered(1, 101), ",") + ".json",
		"/films/ar/catalog/movie/top/search=" + strings.Repeat("a", 101) + ".json",
		"/films/ar/names/movie/tt0068646,238.json", "/films/ar/names/movie/" + strings.Repeat("tt0068646,", 60) + "tt0068646.json",
		"/films/key", "/films/ar", "/films/ar/addon_catalog/all/community.json",
	} {
		answer := httptest.NewRecorder()
		f.ServeHTTP(answer, &http.Request{Method: http.MethodGet, URL: &url.URL{Path: path, RawPath: path}, Body: http.NoBody})
		if answer.Code != http.StatusNotFound {
			t.Errorf("%s is answered with %d", path, answer.Code)
		}
	}
	if w.count() != before {
		t.Errorf("somebody was asked: %v", w.asked[before:])
	}
}

func TestABusyTMDBIsAskedOnceMore(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	w.busy = 1
	start := time.Now()
	read(t, f, "/films/ar/meta/movie/tt0068646.json")
	if time.Since(start) < time.Second {
		t.Error("TMDB asked for a pause and got none")
	}
}

func TestAKeyThatStoppedWorkingIsTold(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	f.key.text = badKey // As if TMDB had forgotten it.
	if answer := call(f, http.MethodGet, "/films/ar/meta/movie/tt0068646.json", ""); answer.Code != http.StatusForbidden || strings.Contains(answer.Body.String(), badKey) {
		t.Errorf("the answer is %d %s", answer.Code, answer.Body)
	}
	if read(t, f, "/films")["refused"] != true {
		t.Error("nobody tells the viewer")
	}
	before := w.count()
	call(f, http.MethodGet, "/films/ar/catalog/movie/top.json", "")
	if w.count() != before {
		t.Error("TMDB is asked again and again with a key it refused")
	}
}

func TestALateRefusalLeavesANewKeyAlone(t *testing.T) {
	w := newWorld(t)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	old := f.key.get()
	if err := f.key.set("00000000000000000000000000000000"); err != nil {
		t.Fatal(err)
	}
	if f.key.refuse(old); f.key.refused.Load() {
		t.Error("the new key counts as refused")
	}
	f.key.refuse(f.key.get())
	before := w.count()
	if err := f.ask(t.Context(), "/movie/238", nil, &struct{}{}); !errors.Is(err, errRefused) || w.count() != before {
		t.Errorf("a refused key is sent again: %v", err)
	}
}

func TestAKeyIsNeverSentOn(t *testing.T) {
	f := newFilms(t, t.TempDir(), newWorld(t))
	next := httptest.NewRequest(http.MethodGet, "https://somebody.example/", nil)
	if err := f.client.CheckRedirect(next, nil); err != http.ErrUseLastResponse {
		t.Errorf("a question goes on to somebody else: %v", err)
	}
}

// Home shows hundreds of titles, and somebody opens one of them right away.
func TestAPageDoesNotWaitBehindTheLists(t *testing.T) {
	w := newWorld(t)
	w.answers["/discover/movie"] = pageWith(1, w.addFilms(1, 3)...)
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	f.lists, f.wait.list = rate.NewLimiter(rate.Every(time.Hour), 1), 100*time.Millisecond
	if answer := call(f, http.MethodGet, "/films/ar/catalog/movie/top.json", ""); answer.Code != http.StatusBadGateway {
		t.Errorf("a list that isn't there yet is answered with %d", answer.Code)
	}
	read(t, f, "/films/ar/meta/movie/tt0068646.json")
}

func TestAListThatWasTooSlowIsThereTheNextTime(t *testing.T) {
	w := newWorld(t)
	w.answers["/discover/movie"] = pageWith(1, w.addFilms(1, 3)...)
	w.slow["/movie/2"] = 200 * time.Millisecond
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	f.wait.list = 50 * time.Millisecond
	call(f, http.MethodGet, "/films/en/catalog/movie/top.json", "")
	time.Sleep(400 * time.Millisecond)
	before := w.count()
	if ids := idsOf(t, f, "/films/en/catalog/movie/top.json"); len(ids) != 3 || w.count() != before {
		t.Errorf("the second time there is %v after %d new questions", ids, w.count()-before)
	}
}

func TestTheNumbersThatStreamsAreAskedWith(t *testing.T) {
	row := func(season, from, to int) (all []episode) {
		for i := from; i <= to; i++ {
			all = append(all, episode{Season: season, Number: i})
		}
		return all
	}
	table := mustRead([]byte(`{"tt1":[[1,13,12,2,1],[0,2,1,0,5]]}`))["tt1"]
	got := numbersOf(slices.Concat(row(0, 1, 2), row(1, 1, 24)), table)
	want := slices.Concat([]number{{0, 1}, {0, 5}}, numbersOf(row(1, 1, 12), nil), numbersOf(row(2, 1, 12), nil))
	if !slices.Equal(got, want) {
		t.Errorf("the numbers are %v", got)
	}
	both := slices.Concat(row(1, 1, 24), row(2, 1, 3)) // TMDB made a second season by now.
	if got := numbersOf(both, table); !slices.Equal(got, numbersOf(both, nil)) {
		t.Errorf("two episodes have one number: %v", got)
	}
	// A special of TMDB has the number of an episode that is a special for the others.
	got = numbersOf(slices.Concat(row(0, 1, 3), row(1, 1, 2)), []stretch{{1, 2, 1, 0, 2}})
	if want := []number{{0, 1}, {0, 4}, {0, 3}, {1, 1}, {0, 2}}; !slices.Equal(got, want) {
		t.Errorf("a special took the number of an episode: %v", got)
	}
	// The table itself gives one number twice, and more episodes come after that.
	if got := numbersOf(row(1, 1, 6), []stretch{{1, 2, 0, 2, 1}, {1, 1, 1, 2, 2}}); !slices.Equal(got, numbersOf(row(1, 1, 6), nil)) {
		t.Errorf("the episodes after the one that is there twice are %v", got)
	}
	// The row still grows.
	got = numbersOf(row(1, 1, 5), []stretch{{1, 3, 0, 2, 1}})
	if want := []number{{1, 1}, {1, 2}, {2, 1}, {2, 2}, {2, 3}}; !slices.Equal(got, want) {
		t.Errorf("the new episodes are %v", got)
	}
	for _, wrong := range []string{`{"tt1":[[1,0,1,1,1]]}`, `{"tt1":[[1,1,-1,1,1]]}`, `{"tt1":[[-1,1,1,1,1]]}`} {
		if json.Unmarshal([]byte(wrong), &map[string][]stretch{}) == nil {
			t.Errorf("%s is taken", wrong)
		}
	}
}

func TestEveryNumberInTheTableIsUsedOnce(t *testing.T) {
	for imdb, table := range otherNumbers {
		if !imdbID.MatchString(imdb) {
			t.Errorf("%q is no number of IMDb", imdb)
		}
		ours, theirs := map[number]bool{}, map[number]bool{}
		for _, s := range table {
			for i := range max(s.count, 1) {
				our, their := number{s.season, s.from + i}, number{s.theirSeason, s.theirFrom + i}
				if ours[our] || theirs[their] {
					t.Errorf("%s has %v or %v twice", imdb, our, their)
				}
				ours[our], theirs[their] = true, true
			}
		}
	}
}

// A library of another app can know a title by its number at TMDB.
func TestANumberOfTMDBGivesTheOneOfIMDb(t *testing.T) {
	w := newWorld(t)
	w.answers["/movie/12"] = `{"id":12,"imdb_id":""}`
	w.answers["/movie/13"] = `{"id":13,"imdb_id":"nm0000001"}`
	f := newFilms(t, t.TempDir(), w)
	enter(t, f)
	for path, want := range map[string]string{"movie/238": "tt0068646", "series/7": "tt1000000"} {
		for range 2 {
			if got := read(t, f, "/films/en/number/"+path+".json")["id"]; got != want {
				t.Errorf("%s is %v and should be %s", path, got, want)
			}
		}
	}
	if times := w.times("/movie/238"); times != 1 {
		t.Errorf("the same number was asked for %d times", times)
	}
	before := w.count()
	for _, path := range []string{"movie/0", "movie/-1", "movie/tt0068646", "movie/12345678901", "movie/2%2F3", "other/238"} {
		if answer := call(f, http.MethodGet, "/films/en/number/"+path+".json", ""); answer.Code != http.StatusNotFound {
			t.Errorf("%s is answered with %d", path, answer.Code)
		}
	}
	if w.count() != before {
		t.Error("TMDB was asked for something that is no number")
	}
	for _, path := range []string{"movie/12", "movie/13", "movie/14"} {
		if answer := call(f, http.MethodGet, "/films/en/number/"+path+".json", ""); answer.Code != http.StatusNotFound {
			t.Errorf("%s has no number at IMDb and is answered with %d", path, answer.Code)
		}
	}
}
