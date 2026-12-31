package trakt

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"time"
)

const (
	// Trakt counts a title as seen from here on.
	seenFrom = 80
	// Below this it takes nothing.
	leastProgress = 1
	// So long after it happened, "I have just stopped" is still true.
	fresh = 5 * time.Minute
	// A place in the middle of a title is of no use later: the person has gone on somewhere by then.
	placeAge = 24 * time.Hour
	// What was seen waits this long for a way to Trakt.
	seenAge    = 60 * 24 * time.Hour
	maxWaiting = 2000
)

var imdbID = regexp.MustCompile(`^tt\d{5,10}$`)

// watch is something that happened in the player.
type watch struct {
	Action   string  `json:"action"` // start, pause, stop, or at: still playing.
	Progress float64 `json:"progress"`
	Type     string  `json:"type"` // movie or series
	IMDB     string  `json:"imdb"`
	Name     string  `json:"name,omitempty"`
	Year     int     `json:"year,omitempty"`
	Season   int     `json:"season,omitempty"`
	Number   int     `json:"number,omitempty"`

	At time.Time `json:"at"`
	// Trakt may have taken it already: the answer was lost on the way.
	Unsure bool `json:"unsure,omitempty"`

	number int // Only for the queue, as long as the app runs.
}

func (w watch) makesSense() bool {
	isAction := w.Action == "start" || w.Action == "pause" || w.Action == "stop" || w.Action == "at"
	isTitle := w.Type == "movie" && w.Season == 0 && w.Number == 0 || w.Type == "series" && w.Season >= 0 && w.Number > 0
	return isAction && isTitle && imdbID.MatchString(w.IMDB) && w.Progress >= 0 && w.Progress <= 100 && !math.IsNaN(w.Progress) && len(w.Name) < 500
}

func (w watch) isSame(other watch) bool {
	return w.Type == other.Type && w.IMDB == other.IMDB && w.Season == other.Season && w.Number == other.Number
}

func (w watch) isSeen() bool { return w.Progress >= seenFrom }

func (w watch) isTooOld(now time.Time) bool {
	if w.isSeen() {
		return now.Sub(w.At) > seenAge
	}
	return now.Sub(w.At) > placeAge
}

type ids map[string]any

// Finder knows the number of an episode at TMDB, which counts like Trakt does. It is 0 for one that it doesn't know.
type Finder func(ctx context.Context, imdb string, season, number int) int

// title is how Trakt calls what was watched. An episode without a number of its own is named by its series.
func (w watch) title(episode int) map[string]any {
	switch {
	case w.Type == "movie":
		return map[string]any{"movie": map[string]any{"title": w.Name, "year": w.Year, "ids": ids{"imdb": w.IMDB}}}
	case episode != 0:
		return map[string]any{"episode": map[string]any{"ids": ids{"tmdb": episode}}}
	}
	return map[string]any{
		"show":    map[string]any{"ids": ids{"imdb": w.IMDB}},
		"episode": map[string]any{"season": w.Season, "number": w.Number},
	}
}

// history is the same for something that was seen a while ago.
func (w watch) history(episode int) map[string]any {
	at := w.At.UTC().Format(time.RFC3339)
	switch {
	case w.Type == "movie":
		return map[string]any{"movies": []any{map[string]any{"title": w.Name, "year": w.Year, "ids": ids{"imdb": w.IMDB}, "watched_at": at}}}
	case episode != 0:
		return map[string]any{"episodes": []any{map[string]any{"ids": ids{"tmdb": episode}, "watched_at": at}}}
	}
	return map[string]any{"shows": []any{map[string]any{"ids": ids{"imdb": w.IMDB}, "seasons": []any{
		map[string]any{"number": w.Season, "episodes": []any{map[string]any{"number": w.Number, "watched_at": at}}},
	}}}}
}

// tell sends one thing. It is errStranger if Trakt will never take it.
func (p *person) tell(ctx context.Context, turn int, w watch) error {
	episode := 0
	if w.Type == "series" && p.trakt.find != nil {
		episode = p.trakt.find(ctx, w.IMDB, w.Season, w.Number)
	}
	isLate := p.trakt.now().Sub(w.At) > fresh || w.Unsure
	err := p.tellAs(ctx, turn, w, episode, isLate)
	if errors.Is(err, errStranger) && episode != 0 {
		err = p.tellAs(ctx, turn, w, 0, isLate)
	}
	return err
}

func (p *person) tellAs(ctx context.Context, turn int, w watch, episode int, isLate bool) error {
	if isLate && w.isSeen() {
		// It doesn't look for doubles itself.
		if isThere, err := p.hasSeen(ctx, turn, w, episode); err != nil || isThere {
			return err
		}
		var took struct {
			Added struct {
				Movies   int `json:"movies"`
				Episodes int `json:"episodes"`
			} `json:"added"`
		}
		err := p.change(ctx, turn, w, "/sync/history", w.history(episode), &took)
		if err == nil && took.Added.Movies+took.Added.Episodes == 0 {
			return errStranger // It says yes to the question, and only in the answer that it doesn't know the title.
		}
		return err
	}
	question := w.title(episode)
	question["progress"] = math.Round(w.Progress*100) / 100
	return p.change(ctx, turn, w, "/scrobble/"+w.Action, question, nil)
}

// hasSeen tells whether the history has the title around the time of w.
func (p *person) hasSeen(ctx context.Context, turn int, w watch, episode int) (bool, error) {
	kind := "movies"
	if w.Type == "series" {
		kind = "episodes"
	}
	type named struct {
		IDs struct {
			IMDB string `json:"imdb"`
			TMDB int    `json:"tmdb"`
		} `json:"ids"`
		Season int `json:"season"`
		Number int `json:"number"`
	}
	const around = 6 * time.Hour
	query := url.Values{"limit": {"250"}, "start_at": {w.At.Add(-around).UTC().Format(time.RFC3339)}, "end_at": {w.At.Add(around).UTC().Format(time.RFC3339)}}
	for page := 1; page <= 4; page++ {
		var seen []struct {
			Movie   named `json:"movie"`
			Show    named `json:"show"`
			Episode named `json:"episode"`
		}
		query.Set("page", fmt.Sprint(page))
		if err := p.ask(ctx, turn, http.MethodGet, "/sync/history/"+kind+"?"+query.Encode(), nil, &seen); err != nil {
			return false, err
		}
		for _, one := range seen {
			if w.Type == "movie" && one.Movie.IDs.IMDB == w.IMDB || episode != 0 && one.Episode.IDs.TMDB == episode ||
				w.Type == "series" && one.Show.IDs.IMDB == w.IMDB && one.Episode.Season == w.Season && one.Episode.Number == w.Number {
				return true, nil
			}
		}
		if len(seen) == 0 {
			break
		}
	}
	return false, nil
}
