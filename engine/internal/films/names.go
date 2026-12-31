package films

import (
	"context"
	"errors"
	"strings"
	"sync"

	"golang.org/x/sync/errgroup"
)

// The most names that one question asks for, and how many of them are looked for at a time: a page that somebody opens
// meanwhile doesn't wait behind all of them.
const (
	maxNames    = 60
	namesAtOnce = 8
)

// words is what a page shows of films or series in a language, by their number at IMDb: the name, the poster with that name on
// it, and what the title is about. Whatever a title doesn't have in that language is left out.
type words struct {
	Names   map[string]string `json:"names"`
	Posters map[string]string `json:"posters"`
	Texts   map[string]string `json:"texts"`
	// Those that TMDB said nothing about, so it makes sense to ask again.
	Missed []string `json:"missed"`
}

// words gives them for all the titles of a page at once. A title that TMDB did not tell in time is missed, and what comes
// later is kept for the next time.
//
// The page shows them, and nothing else takes them: the library of the viewer keeps the English name and its poster.
func (f *Films) words(ctx context.Context, kind, ids, language string) (words, error) {
	all := words{map[string]string{}, map[string]string{}, map[string]string{}, []string{}}
	asked := strings.Split(ids, ",")
	if len(asked) > maxNames {
		return all, errNotHere
	}
	for _, id := range asked {
		if !imdbID.MatchString(id) {
			return all, errNotHere
		}
	}
	var (
		mu    sync.Mutex
		group errgroup.Group
	)
	group.SetLimit(namesAtOnce)
	for _, id := range asked {
		group.Go(func() error {
			t, err := f.titleOf(ctx, kind, id)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				if !errors.Is(err, errNotHere) {
					all.Missed = append(all.Missed, id)
				}
				return nil
			}
			if language == "en" {
				put(all.Names, id, t.Name)
				put(all.Posters, id, t.Poster)
			} else {
				put(all.Names, id, t.Names[language])
				put(all.Posters, id, t.Posters[language])
			}
			put(all.Texts, id, t.Texts[language])
			return nil
		})
	}
	return all, group.Wait()
}

func put(words map[string]string, id, word string) {
	if word != "" {
		words[id] = word
	}
}
