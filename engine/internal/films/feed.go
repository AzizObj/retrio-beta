package films

import (
	"context"
	"net/url"
	"strconv"
	"time"
)

// feedPages is how many pages of each list are in the feed. One question gives twenty names.
const feedPages = 30

var feedAge = age{fresh: 7 * 24 * time.Hour, quick: 60 * 24 * time.Hour}

// known is a title that the search proposes while somebody writes. The app takes only the words from it, so it needs no
// number at IMDb.
type known struct {
	ID         string `json:"id"`
	Kind       string `json:"type"`
	Name       string `json:"name"`
	Years      string `json:"releaseInfo"`
	Poster     string `json:"poster"`
	Popularity int    `json:"popularity"` // How many people voted for it.
}

// feed has the best known films and series, so that the search can propose names without asking anybody.
func (f *Films) feed(ctx context.Context) (any, error) {
	return kept(ctx, f, "feed 1", feedAge, func(ctx context.Context) ([]known, error) {
		ctx = inLane(ctx, f.quiet)
		feed := []known{}
		seen := map[string]bool{}
		for _, kind := range []string{"movie", "series"} {
			for _, order := range []string{"vote_count.desc", "popularity.desc"} {
				for number := 1; number <= feedPages; number++ {
					names, err := f.bestKnown(ctx, kind, order, number)
					if err != nil {
						return nil, err
					}
					for _, one := range names {
						if key := one.Kind + one.ID; !seen[key] {
							seen[key] = true
							feed = append(feed, one)
						}
					}
				}
			}
		}
		return feed, nil
	})
}

func (f *Films) bestKnown(ctx context.Context, kind, order string, number int) ([]known, error) {
	var answer struct {
		Results []struct {
			ID       int    `json:"id"`
			Title    string `json:"title"`
			Name     string `json:"name"`
			Released string `json:"release_date"`
			Aired    string `json:"first_air_date"`
			Poster   string `json:"poster_path"`
			Votes    int    `json:"vote_count"`
		} `json:"results"`
	}
	err := f.ask(ctx, "/discover/"+tmdbKind(kind), url.Values{
		"language": {"en-US"}, "include_adult": {"false"}, "sort_by": {order}, "vote_count.gte": {"50"},
		"page": {strconv.Itoa(number)},
	}, &answer)
	names := []known{}
	for _, one := range answer.Results {
		names = append(names, known{
			ID: "tmdb:" + strconv.Itoa(one.ID), Kind: kind, Name: first(one.Title, one.Name),
			Years: year(first(one.Released, one.Aired)), Poster: picture("w185", one.Poster), Popularity: one.Votes,
		})
	}
	return names, err
}
