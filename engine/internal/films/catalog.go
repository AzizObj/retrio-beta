package films

import (
	"cmp"
	"context"
	"errors"
	"maps"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// How many titles one answer has. TMDB has 20 on a page too, but not all of them can be used.
	pageSize  = 20
	atOnce    = 8
	maxLists  = 64
	maxPages  = 500
	maxSkip   = 2000
	maxSearch = 100
	maxWorks  = 60
	// How many pages are read for one answer before it is given with less than it could have.
	pagesAtOnce = 5
	// The longest that somebody works on a list after everybody has left it.
	listEnds = time.Minute

	// Shows of every day, which would fill the list of popular series.
	daily = "10763,10764,10766,10767"
)

var (
	listAge = age{fresh: 6 * time.Hour, quick: 3 * 24 * time.Hour}
	aYear   = regexp.MustCompile(`^(19|20)[0-9]{2}$`)
)

// What the app calls genres. TMDB has other ones for series, and none for some of them.
var (
	movieGenres = map[string]string{
		"Action": "28", "Adventure": "12", "Animation": "16", "Comedy": "35", "Crime": "80", "Documentary": "99",
		"Drama": "18", "Family": "10751", "Fantasy": "14", "History": "36", "Horror": "27", "Mystery": "9648",
		"Romance": "10749", "Sci-Fi": "878", "Thriller": "53", "War": "10752", "Western": "37",
	}
	seriesGenres = map[string]string{
		"Action": "10759", "Adventure": "10759", "Animation": "16", "Comedy": "35", "Crime": "80",
		"Documentary": "99", "Drama": "18", "Family": "10751", "Fantasy": "10765", "Mystery": "9648",
		"Sci-Fi": "10765", "War": "10768", "Western": "37", "Reality-TV": "10764", "Talk-Show": "10767",
	}
)

// question is what to ask TMDB for a list of the app.
type question struct {
	kind   string
	path   string
	query  url.Values
	person string // Somebody whose works come first, if there is one of that name.
	imdb   string // The list is only this title.
}

func (q question) name() string {
	return strings.Join([]string{q.kind, q.path, q.query.Encode(), q.person, q.imdb}, " ")
}

// list is a list of TMDB as far as somebody looked at it. What has no number at IMDb is left out, so the place of a title
// here isn't its place at TMDB.
type list struct {
	mu     sync.Mutex // Whoever puts something in works on the list.
	born   time.Time
	used   int // The turn in which somebody looked at it. Whoever holds the lock of all lists writes it.
	titles []title
	seen   map[int]bool
	page   int
	done   bool
}

type page struct {
	IDs   []int `json:"ids"`
	Pages int   `json:"pages"`
}

// catalog is a list from a place on. more is the end of the address, as the app wrote it.
func (f *Films) catalog(ctx context.Context, kind, id, more, language string) (any, error) {
	extra, err := url.ParseQuery(more)
	if err != nil {
		return nil, errNotHere
	}
	if ids := extra.Get("lastVideosIds"); id == "last-videos" || id == "calendar-videos" {
		return f.shows(ctx, kind, first(ids, extra.Get("calendarVideosIds")), language)
	}
	q, err := questionOf(kind, id, extra)
	if err != nil {
		return nil, err
	}
	skip, _ := strconv.Atoi(extra.Get("skip"))
	metas := []map[string]any{}
	if skip < 0 || skip > maxSkip {
		return map[string]any{"metas": metas}, nil
	}
	ctx, cancel := context.WithTimeout(ctx, f.wait.list)
	defer cancel()
	titles, err := f.part(ctx, q, skip)
	if err != nil {
		return nil, err
	}
	for _, t := range titles {
		metas = append(metas, t.meta(kind, language))
	}
	return map[string]any{"metas": metas}, nil
}

// questionOf turns a list of the app into a question.
func questionOf(kind, id string, extra url.Values) (question, error) {
	genre, search := extra.Get("genre"), strings.TrimSpace(extra.Get("search"))
	if search != "" {
		if id != "top" || len([]rune(search)) > maxSearch {
			return question{}, errNotHere
		}
		if imdbID.MatchString(search) {
			return question{kind: kind, imdb: search}, nil
		}
		query := url.Values{"query": {search}, "include_adult": {"false"}}
		return question{kind: kind, path: "/search/" + tmdbKind(kind), query: query, person: search}, nil
	}
	genres, inYear, known, wellKnown := movieGenres, "primary_release_year", "100", "500"
	if kind == "series" {
		genres, inYear, known, wellKnown = seriesGenres, "first_air_date_year", "50", "300"
	}
	query := url.Values{"sort_by": {"popularity.desc"}, "include_adult": {"false"}, "vote_count.gte": {known}}
	if kind == "series" && genre != "Reality-TV" && genre != "Talk-Show" {
		query.Set("without_genres", daily)
	}
	switch id {
	case "top":
	case "year":
		if !aYear.MatchString(genre) {
			return question{}, errNotHere
		}
		query.Set(inYear, genre)
		query.Set("vote_count.gte", "10") // A new one has few votes yet.
		genre = ""
	case "imdbRating":
		query.Set("vote_average.gte", "7.5")
		query.Set("vote_count.gte", wellKnown)
	default:
		return question{}, errNotHere
	}
	if genre != "" {
		if genres[genre] == "" {
			return question{}, errNotHere
		}
		query.Set("with_genres", genres[genre])
	}
	return question{kind: kind, path: "/discover/" + tmdbKind(kind), query: query}, nil
}

// part gives the titles from a place on. The work goes on after somebody has left, so the next one who asks finds it done.
func (f *Films) part(ctx context.Context, q question, skip int) ([]title, error) {
	type answer struct {
		titles []title
		err    error
	}
	given := make(chan answer, 1)
	f.work.Go(func() {
		lasting, cancel := context.WithTimeout(inLane(f.ctx, f.lists), listEnds)
		defer cancel()
		l := f.list(q.name(), skip == 0)
		l.mu.Lock()
		defer l.mu.Unlock()
		err := f.fill(lasting, l, q, skip)
		from, to := min(skip, len(l.titles)), min(skip+pageSize, len(l.titles))
		given <- answer{slices.Clone(l.titles[from:to]), err}
	})
	select {
	case answer := <-given:
		return answer.titles, answer.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// list finds the list somebody looks at. From its beginning it is made again after some hours.
func (f *Films) list(name string, beginning bool) *list {
	f.mu.Lock()
	defer f.mu.Unlock()
	l := f.open[name]
	if l == nil || beginning && time.Since(l.born) > listAge.fresh {
		if l == nil && len(f.open) >= maxLists {
			f.closeOldest()
		}
		l = &list{born: time.Now(), seen: map[int]bool{}}
		f.open[name] = l
	}
	f.turn++
	l.used = f.turn
	return l
}

// closeOldest forgets the list that nobody has looked at for the longest time.
func (f *Films) closeOldest() {
	oldest := ""
	for name, l := range f.open {
		if oldest == "" || l.used < f.open[oldest].used {
			oldest = name
		}
	}
	delete(f.open, oldest)
}

// fill reads pages until there is an answer from a place on. An empty one would mean that the list ends there.
func (f *Films) fill(ctx context.Context, l *list, q question, skip int) error {
	for read := 0; len(l.titles) < skip+pageSize && !l.done; read++ {
		if len(l.titles) > skip && read >= pagesAtOnce {
			return nil
		}
		if err := f.lengthen(ctx, l, q); err != nil {
			if len(l.titles) > skip {
				return nil
			}
			return err
		}
	}
	return nil
}

// lengthen adds the next page of TMDB to a list.
func (f *Films) lengthen(ctx context.Context, l *list, q question) error {
	next, err := f.page(ctx, q, l.page+1)
	if err != nil {
		return err
	}
	var ids []int
	for _, id := range next.IDs {
		if !l.seen[id] && !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	titles, err := f.titles(ctx, q.kind, ids)
	if err != nil {
		return err
	}
	for _, t := range titles {
		l.seen[t.ID] = true
		if t.IMDB != "" && t.Name != "" && t.Poster != "" {
			l.titles = append(l.titles, t)
		}
	}
	l.page++
	l.done = l.page >= next.Pages
	return nil
}

// titles are what TMDB knows about some numbers. One that it can't tell is left out. If it can't tell most of them, something
// else is wrong, and a list without them would stay like that for hours.
func (f *Films) titles(ctx context.Context, kind string, ids []int) ([]title, error) {
	found := make([]title, len(ids))
	failed := make([]error, len(ids))
	each(len(ids), func(i int) {
		found[i], failed[i] = f.title(ctx, kind, ids[i], titleAge)
	})
	known := []title{}
	var missed []error
	for i, err := range failed {
		switch {
		case err == nil:
			known = append(known, found[i])
		case !errors.Is(err, errNotHere):
			missed = append(missed, err)
		}
	}
	if len(missed)*2 > len(ids) {
		return nil, missed[0]
	}
	return known, nil
}

// each does something for every place of a list, a few at a time.
func each(count int, do func(int)) {
	var group sync.WaitGroup
	turn := make(chan struct{}, atOnce)
	for i := range count {
		turn <- struct{}{}
		group.Go(func() {
			defer func() { <-turn }()
			do(i)
		})
	}
	group.Wait()
}

func (f *Films) page(ctx context.Context, q question, number int) (page, error) {
	if q.imdb != "" {
		id, err := f.find(ctx, q.kind, q.imdb)
		if errors.Is(err, errNotHere) {
			return page{}, nil
		}
		return page{IDs: []int{id}, Pages: 1}, err
	}
	found, err := f.pageOf(ctx, q.path, q.query, number)
	if err == nil && number == 1 && q.person != "" {
		// Without the works of a person the titles of that name are still an answer.
		if works, err := f.works(ctx, q.kind, q.person); err == nil {
			found.IDs = slices.Concat(works, found.IDs)
		}
	}
	return found, err
}

func (f *Films) pageOf(ctx context.Context, path string, query url.Values, number int) (page, error) {
	return kept(ctx, f, "page "+path+"?"+query.Encode()+" "+strconv.Itoa(number), listAge, func(ctx context.Context) (page, error) {
		var answer struct {
			Results []struct {
				ID int `json:"id"`
			} `json:"results"`
			Pages int `json:"total_pages"`
		}
		asked := maps.Clone(query)
		asked.Set("language", "en-US")
		asked.Set("page", strconv.Itoa(number))
		if err := f.ask(ctx, path, asked, &answer); err != nil {
			return page{}, err
		}
		p := page{IDs: []int{}, Pages: min(answer.Pages, maxPages)}
		for _, result := range answer.Results {
			p.IDs = append(p.IDs, result.ID)
		}
		return p, nil
	})
}

// works are the best known films or series of a person, for a search with exactly that name: the names on a page lead here.
// One word alone is more often the name of a film.
func (f *Films) works(ctx context.Context, kind, name string) ([]int, error) {
	if !strings.Contains(name, " ") {
		return nil, errNotHere
	}
	return kept(ctx, f, "works "+kind+" "+strings.ToLower(name), listAge, func(ctx context.Context) ([]int, error) {
		var people struct {
			Results []struct {
				ID       int    `json:"id"`
				Name     string `json:"name"`
				Original string `json:"original_name"`
			} `json:"results"`
		}
		query := url.Values{"query": {name}, "include_adult": {"false"}, "language": {"en-US"}}
		if err := f.ask(ctx, "/search/person", query, &people); err != nil {
			return nil, err
		}
		for _, person := range people.Results { // The best known ones come first.
			if strings.EqualFold(person.Name, name) || strings.EqualFold(person.Original, name) {
				return f.worksOf(ctx, kind, person.ID)
			}
		}
		return []int{}, nil
	})
}

func (f *Films) worksOf(ctx context.Context, kind string, person int) ([]int, error) {
	type work struct {
		ID        int    `json:"id"`
		Votes     int    `json:"vote_count"`
		Character string `json:"character"`
		Job       string `json:"job"`
	}
	var answer struct {
		Cast []work `json:"cast"`
		Crew []work `json:"crew"`
	}
	path := "/person/" + strconv.Itoa(person) + "/" + tmdbKind(kind) + "_credits"
	if err := f.ask(ctx, path, url.Values{"language": {"en-US"}}, &answer); err != nil {
		return nil, err
	}
	// Somebody who only came to a show as a guest isn't what people look for.
	all := slices.DeleteFunc(answer.Cast, func(w work) bool { return strings.HasPrefix(w.Character, "Self") })
	for _, w := range answer.Crew {
		if w.Job == "Director" || w.Job == "Creator" || w.Job == "Writer" || w.Job == "Screenplay" {
			all = append(all, w)
		}
	}
	slices.SortStableFunc(all, func(a, b work) int { return cmp.Compare(b.Votes, a.Votes) })
	ids := []int{}
	for _, w := range all {
		if len(ids) < maxWorks && !slices.Contains(ids, w.ID) {
			ids = append(ids, w.ID)
		}
	}
	return ids, nil
}
