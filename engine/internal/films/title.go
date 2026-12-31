package films

import (
	"context"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	pictures = "https://image.tmdb.org/t/p/"

	// A picture that fills the page of a large screen has at least so many points.
	wideEnough = 1920

	// A poster is taken when it is as sharp as it is shown, and has the shape of the others: two to three, or nearly.
	posterEnough = 500
	narrowest    = 0.62
	widest       = 0.72

	maxPeople = 10
)

var (
	findAge  = age{fresh: 7 * 24 * time.Hour, quick: 30 * 24 * time.Hour}
	titleAge = age{fresh: 24 * time.Hour, quick: 7 * 24 * time.Hour}
	// The page of a series that goes on has to know its new season.
	seriesAge = age{fresh: 6 * time.Hour}
)

// The names the app knows for genres. It has its own words for them in every language.
var genreNames = map[int][]string{
	28: {"Action"}, 12: {"Adventure"}, 16: {"Animation"}, 35: {"Comedy"}, 80: {"Crime"}, 99: {"Documentary"},
	18: {"Drama"}, 10751: {"Family"}, 14: {"Fantasy"}, 36: {"History"}, 27: {"Horror"}, 9648: {"Mystery"},
	10749: {"Romance"}, 878: {"Sci-Fi"}, 53: {"Thriller"}, 10752: {"War"}, 37: {"Western"},
	10759: {"Action", "Adventure"}, 10765: {"Sci-Fi", "Fantasy"}, 10768: {"War"}, 10764: {"Reality-TV"},
	10767: {"Talk-Show"},
}

// title is a film or a series, as it is kept on the disk.
type title struct {
	ID         int               `json:"id"`
	IMDB       string            `json:"imdb"`
	Name       string            `json:"name"`
	Names      map[string]string `json:"names"` // By language, only where it is another than the English one.
	Texts      map[string]string `json:"texts"` // By language.
	Poster     string            `json:"poster"`
	Posters    map[string]string `json:"posters"` // By language, without the English one.
	Background string            `json:"background"`
	Logo       string            `json:"logo"`
	Released   string            `json:"released"` // 2008-01-20
	Ended      string            `json:"ended"`
	Continues  bool              `json:"continues"`
	Minutes    int               `json:"minutes"`
	Genres     []string          `json:"genres"`
	Cast       []string          `json:"cast"`
	Directors  []string          `json:"directors"`
	Writers    []string          `json:"writers"`
	Trailer    string            `json:"trailer"`
	Seasons    []int             `json:"seasons"`
	Evening    int               `json:"evening"` // The hours from the beginning of a day in London until its episode is out.
}

// answerTitle is what TMDB says about a film or a series. The two have other names for the same things.
type answerTitle struct {
	ID    int    `json:"id"`
	IMDB  string `json:"imdb_id"`
	Title string `json:"title"`
	Name  string `json:"name"`

	OriginalTitle    string `json:"original_title"`
	OriginalName     string `json:"original_name"`
	OriginalLanguage string `json:"original_language"`

	Overview     string `json:"overview"`
	Poster       string `json:"poster_path"`
	Backdrop     string `json:"backdrop_path"`
	ReleaseDate  string `json:"release_date"`
	FirstAirDate string `json:"first_air_date"`
	LastAirDate  string `json:"last_air_date"`
	Status       string `json:"status"`
	Runtime      int    `json:"runtime"`
	RunTimes     []int  `json:"episode_run_time"`
	Genres       []struct {
		ID int `json:"id"`
	} `json:"genres"`
	Countries []string `json:"origin_country"`
	Networks  []struct {
		ID int `json:"id"`
	} `json:"networks"`
	CreatedBy []struct {
		Name string `json:"name"`
	} `json:"created_by"`
	Seasons []struct {
		Number   int `json:"season_number"`
		Episodes int `json:"episode_count"`
	} `json:"seasons"`
	ExternalIDs struct {
		IMDB string `json:"imdb_id"`
	} `json:"external_ids"`
	Images struct {
		Backdrops []backdrop `json:"backdrops"`
		Posters   []poster   `json:"posters"`
		Logos     []struct {
			Path     string `json:"file_path"`
			Language string `json:"iso_639_1"`
		} `json:"logos"`
	} `json:"images"`
	Videos struct {
		Results []struct {
			Key      string `json:"key"`
			Site     string `json:"site"`
			Type     string `json:"type"`
			Official bool   `json:"official"`
		} `json:"results"`
	} `json:"videos"`
	Credits struct {
		Cast []struct {
			Name string `json:"name"`
		} `json:"cast"`
		Crew []struct {
			Name       string `json:"name"`
			Job        string `json:"job"`
			Department string `json:"department"`
		} `json:"crew"`
	} `json:"credits"`
	Translations struct {
		Translations []struct {
			Language string `json:"iso_639_1"`
			Data     struct {
				Title    string `json:"title"`
				Name     string `json:"name"`
				Overview string `json:"overview"`
			} `json:"data"`
		} `json:"translations"`
	} `json:"translations"`
}

// backdrop is a wide picture. One with a language has words on it.
type backdrop struct {
	Path     string  `json:"file_path"`
	Language *string `json:"iso_639_1"`
	Width    int     `json:"width"`
	Height   int     `json:"height"`
}

// poster is a tall picture with the name of the title on it, in its language.
type poster struct {
	Path     string `json:"file_path"`
	Language string `json:"iso_639_1"`
	Width    int    `json:"width"`
	Height   int    `json:"height"`
}

func tmdbKind(kind string) string {
	if kind == "series" {
		return "tv"
	}
	return "movie"
}

// find looks up the number that TMDB has for a number of IMDb.
func (f *Films) find(ctx context.Context, kind, imdb string) (int, error) {
	return kept(ctx, f, "number "+kind+" "+imdb, findAge, func(ctx context.Context) (int, error) {
		type result struct {
			ID int `json:"id"`
		}
		var answer struct {
			Movies []result `json:"movie_results"`
			Series []result `json:"tv_results"`
		}
		err := f.ask(ctx, "/find/"+imdb, url.Values{"external_source": {"imdb_id"}}, &answer)
		results := answer.Movies
		if kind == "series" {
			results = answer.Series
		}
		if err != nil {
			return 0, err
		}
		if len(results) == 0 {
			return 0, errNotHere // Not kept: TMDB may learn the number tomorrow.
		}
		return results[0].ID, nil
	})
}

// imdbOf looks up the number that IMDb has for a number of TMDB. Some apps keep the library of the viewer by those.
func (f *Films) imdbOf(ctx context.Context, kind, number string) (string, error) {
	if !tmdbID.MatchString(number) {
		return "", errNotHere
	}
	return kept(ctx, f, "imdb "+kind+" "+number, findAge, func(ctx context.Context) (string, error) {
		var answer answerTitle
		if err := f.ask(ctx, "/"+tmdbKind(kind)+"/"+number, url.Values{"append_to_response": {"external_ids"}}, &answer); err != nil {
			return "", err
		}
		imdb := first(answer.IMDB, answer.ExternalIDs.IMDB)
		if !imdbID.MatchString(imdb) {
			return "", errNotHere // Not kept: TMDB may learn the number tomorrow.
		}
		return imdb, nil
	})
}

// titleOf is all that TMDB knows about a number of IMDb.
func (f *Films) titleOf(ctx context.Context, kind, imdb string) (title, error) {
	id, err := f.find(ctx, kind, imdb)
	if err != nil {
		return title{}, err
	}
	t, err := f.title(ctx, kind, id, titleAge)
	if err == nil && t.Continues {
		t, err = f.title(ctx, kind, id, seriesAge)
	}
	// Whoever asks for a number gets an answer about that number. Another one would be another title in the library.
	t.IMDB = imdb
	return t, err
}

func (f *Films) title(ctx context.Context, kind string, id int, use age) (title, error) {
	path := "/" + tmdbKind(kind) + "/" + strconv.Itoa(id)
	// The number goes up when a title keeps something new, so that nothing older stands for it.
	return kept(ctx, f, "title 3 "+path, use, func(ctx context.Context) (title, error) {
		var answer answerTitle
		err := f.ask(ctx, path, url.Values{
			"language":               {"en-US"},
			"append_to_response":     {"external_ids,images,translations,credits,videos"},
			"include_image_language": {"ar,en,null"},
		}, &answer)
		if err != nil {
			return title{}, err
		}
		return answer.title(kind), nil
	})
}

func (a *answerTitle) title(kind string) title {
	name := first(a.Title, a.Name)
	t := title{
		ID:         a.ID,
		IMDB:       first(a.IMDB, a.ExternalIDs.IMDB),
		Name:       name,
		Names:      map[string]string{},
		Texts:      map[string]string{"en": a.Overview},
		Poster:     picture("w500", a.Poster),
		Posters:    map[string]string{},
		Background: picture("w1280", a.backdrop()),
		Released:   first(a.ReleaseDate, a.FirstAirDate),
		Continues:  a.Status == "Returning Series" || kind == "series" && (a.Status == "In Production" || a.Status == "Planned"),
		Minutes:    a.Runtime,
		Evening:    a.evening(),
	}
	if !imdbID.MatchString(t.IMDB) {
		t.IMDB = ""
	}
	if !t.Continues {
		t.Ended = a.LastAirDate
	}
	if t.Minutes == 0 && len(a.RunTimes) > 0 {
		t.Minutes = a.RunTimes[0]
	}
	for _, genre := range a.Genres {
		for _, name := range genreNames[genre.ID] {
			t.Genres = appendNew(t.Genres, name)
		}
	}
	for _, season := range a.Seasons {
		if season.Episodes > 0 {
			t.Seasons = append(t.Seasons, season.Number)
		}
	}
	a.addArabic(&t)
	a.addPeople(&t)
	for _, logo := range a.Images.Logos {
		if !strings.HasSuffix(logo.Path, ".svg") && logo.Language != "ar" && (t.Logo == "" || logo.Language == "en") {
			t.Logo = picture("w500", logo.Path)
			if logo.Language == "en" {
				break
			}
		}
	}
	for _, video := range a.Videos.Results {
		if video.Site == "YouTube" && video.Type == "Trailer" && (t.Trailer == "" || video.Official) {
			t.Trailer = video.Key
			if video.Official {
				break
			}
		}
	}
	return t
}

func (a *answerTitle) addArabic(t *title) {
	for _, text := range a.Translations.Translations {
		if text.Language != "ar" {
			continue
		}
		if t.Texts["ar"] == "" {
			t.Texts["ar"] = strings.TrimSpace(text.Data.Overview)
		}
		if own := strings.TrimSpace(first(text.Data.Title, text.Data.Name)); t.Names["ar"] == "" && own != "" && own != t.Name {
			t.Names["ar"] = own
		}
	}
	// TMDB leaves a name empty in the language that the work itself has.
	if own := first(a.OriginalTitle, a.OriginalName); t.Names["ar"] == "" && a.OriginalLanguage == "ar" && own != t.Name {
		t.Names["ar"] = own
	}
	if path := a.poster("ar"); path != "" {
		t.Posters["ar"] = picture("w500", path)
	}
}

func (a *answerTitle) addPeople(t *title) {
	for _, person := range a.Credits.Cast[:min(maxPeople, len(a.Credits.Cast))] {
		t.Cast = appendNew(t.Cast, person.Name)
	}
	for _, person := range a.CreatedBy {
		t.Writers = appendNew(t.Writers, person.Name)
	}
	for _, person := range a.Credits.Crew {
		switch {
		case person.Job == "Director":
			t.Directors = appendNew(t.Directors, person.Name)
		case person.Department == "Writing" && len(t.Writers) < maxPeople:
			t.Writers = appendNew(t.Writers, person.Name)
		}
	}
}

// backdrop is the picture that TMDB shows first. If that one is small, it is the best liked large one without words.
func (a *answerTitle) backdrop() string {
	best := ""
	for _, b := range a.Images.Backdrops { // The best liked ones come first.
		if b.Path == a.Backdrop && b.Width >= wideEnough {
			return a.Backdrop
		}
		if best == "" && b.Language == nil && b.Width >= wideEnough && b.Height*17 < b.Width*10 {
			best = b.Path
		}
	}
	return first(best, a.Backdrop)
}

// poster is the best liked one in a language that is good enough to stand among the others.
func (a *answerTitle) poster(language string) string {
	for _, p := range a.Images.Posters { // The best liked ones come first.
		if p.Language == language && p.Width >= posterEnough && float64(p.Width) >= narrowest*float64(p.Height) && float64(p.Width) <= widest*float64(p.Height) {
			return p.Path
		}
	}
	return ""
}

func picture(size, path string) string {
	if path == "" {
		return ""
	}
	return pictures + size + path
}

func first(texts ...string) string {
	for _, text := range texts {
		if text != "" {
			return text
		}
	}
	return ""
}

func appendNew(names []string, name string) []string {
	if name == "" || slices.Contains(names, name) {
		return names
	}
	return append(names, name)
}
