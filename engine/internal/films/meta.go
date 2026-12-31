package films

import (
	"context"
	"fmt"
	"net/url"
	"strings"
)

// meta is the page of a film or a series. The name and the poster are the English ones in every language: the core writes
// them into the library of the viewer, and the app puts the other ones on the screen only (names.go).
func (f *Films) meta(ctx context.Context, kind, imdb, language string) (map[string]any, error) {
	t, err := f.titleOf(ctx, kind, imdb)
	if err != nil {
		return nil, err
	}
	meta := t.meta(kind, language)
	if kind == "series" {
		if meta["videos"], err = f.videos(ctx, t, all, language); err != nil {
			return nil, err // A page without its episodes looks as if there were none.
		}
	}
	return meta, nil
}

// meta is the title in the shape of an add-on, without its episodes.
func (t title) meta(kind, language string) map[string]any {
	meta := map[string]any{
		"id":            t.IMDB,
		"type":          kind,
		"name":          t.Name,
		"genres":        nonNil(t.Genres),
		"releaseInfo":   t.years(kind),
		"links":         t.links(kind),
		"behaviorHints": t.hints(kind),
	}
	for name, text := range map[string]string{
		"description": first(t.Texts[language], t.Texts["en"]),
		"poster":      t.Poster,
		"background":  t.Background,
		"logo":        t.Logo,
		"released":    moment(t.Released, 0),
	} {
		if text != "" {
			meta[name] = text
		}
	}
	if t.Minutes > 0 {
		meta["runtime"] = fmt.Sprintf("%d min", t.Minutes)
	}
	if t.Trailer != "" {
		meta["trailers"] = []map[string]string{{"source": t.Trailer, "type": "Trailer"}}
	}
	return meta
}

// links are the people, each with a search for the name, and the page of TMDB to send to somebody. The core adds the genres,
// because only the core knows where its lists are.
func (t title) links(kind string) []map[string]string {
	links := []map[string]string{{
		"category": "share",
		"name":     t.Name,
		"url":      fmt.Sprintf("https://www.themoviedb.org/%s/%d", tmdbKind(kind), t.ID),
	}}
	for _, group := range []struct {
		category string
		names    []string
	}{{"Cast", t.Cast}, {"Directors", t.Directors}, {"Writers", t.Writers}} {
		for _, name := range group.names {
			links = append(links, map[string]string{
				"category": group.category,
				"name":     name,
				"url":      "stremio:///search?search=" + strings.ReplaceAll(url.QueryEscape(name), "+", "%20"),
			})
		}
	}
	return links
}

func (t title) hints(kind string) map[string]any {
	if kind == "series" {
		return map[string]any{"hasScheduledVideos": t.Continues}
	}
	return map[string]any{"defaultVideoId": t.IMDB, "hasScheduledVideos": false}
}

// years is 1972 for a film, 2008–2013 for a series, and 2025– for one that goes on.
func (t title) years(kind string) string {
	from, to := year(t.Released), year(t.Ended)
	if kind != "series" || from == "" || from == to {
		return from
	}
	return from + "–" + to
}

func year(day string) string {
	if len(day) < 4 {
		return ""
	}
	return day[:4]
}

func nonNil(names []string) []string {
	if names == nil {
		return []string{}
	}
	return names
}
