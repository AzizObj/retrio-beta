package films

import (
	"context"
	"errors"
	"slices"
	"strings"
)

// The most series that one question is about: the core asks for a hundred.
const maxShows = 100

// How many seasons of a series can have something new.
const newestSeasons = 2

// shows are series with their newest episodes, for the notices and the calendar of the app. A series that TMDB didn't tell
// is left out: nothing new is known of it, and the next question is soon. If it told none of them, that is an error.
func (f *Films) shows(ctx context.Context, kind, list, language string) (any, error) {
	ids := strings.Split(list, ",")
	slices.Sort(ids)
	ids = slices.Compact(ids)
	if kind != "series" || list == "" || len(ids) > maxShows {
		return nil, errNotHere
	}
	ctx, cancel := context.WithTimeout(inLane(ctx, f.lists), f.wait.many)
	defer cancel()
	found := make([]map[string]any, len(ids))
	failed := make([]error, len(ids))
	each(len(ids), func(i int) {
		if imdbID.MatchString(ids[i]) { // The library has titles of other add-ons as well.
			found[i], failed[i] = f.show(ctx, ids[i], language)
		}
	})
	shows := []map[string]any{}
	var missed error
	for i, show := range found {
		if failed[i] == nil && show != nil {
			shows = append(shows, show)
		} else if failed[i] != nil && !errors.Is(failed[i], errNotHere) {
			missed = failed[i]
		}
	}
	if len(shows) == 0 && missed != nil {
		return nil, missed
	}
	return map[string]any{"metasDetailed": shows}, nil
}

// newest are the seasons that can have something new. A special isn't announced.
func newest(seasons []int) []int {
	seasons = slices.DeleteFunc(slices.Clone(seasons), func(season int) bool { return season == 0 })
	slices.Sort(seasons)
	return seasons[max(0, len(seasons)-newestSeasons):]
}

func (f *Films) show(ctx context.Context, imdb, language string) (map[string]any, error) {
	t, err := f.titleOf(ctx, "series", imdb)
	if err != nil {
		return nil, err
	}
	videos, err := f.videos(ctx, t, newest, language)
	if err != nil {
		return nil, err
	}
	meta := t.meta("series", language)
	meta["videos"] = videos
	return meta, nil
}
