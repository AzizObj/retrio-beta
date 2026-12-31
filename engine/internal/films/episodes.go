package films

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// TMDB adds up to 20 parts to one answer.
const seasonsAtOnce = 20

// What TMDB calls an episode that has no name in a language.
var noName = regexp.MustCompile(`^(Episode|الحلقة) [0-9]+$`)

type episode struct {
	ID      int    `json:"id"`
	Season  int    `json:"season_number"`
	Number  int    `json:"episode_number"`
	Name    string `json:"name"`
	Text    string `json:"overview"`
	Aired   string `json:"air_date"`
	Picture string `json:"still_path"`
}

// A list with a hole in it is worse than none: the app would keep it, and every mark after the hole would be on another
// episode.
var errHole = errors.New("TMDB left out a season")

func all(seasons []int) []int { return seasons }

// videos are the episodes of some seasons of a series, with the words of a language where TMDB has them.
func (f *Films) videos(ctx context.Context, t title, of func([]int) []int, language string) ([]map[string]any, error) {
	videos, err := f.videosOf(ctx, t, of(t.Seasons), language)
	if !errors.Is(err, errHole) {
		return videos, err
	}
	// The list of seasons is older than the series.
	now, err := f.title(ctx, "series", t.ID, age{})
	if err != nil {
		return nil, err
	}
	now.IMDB = t.IMDB
	return f.videosOf(ctx, now, of(now.Seasons), language)
}

func (f *Films) videosOf(ctx context.Context, t title, seasons []int, language string) ([]map[string]any, error) {
	type answer struct {
		episodes []episode
		err      error
	}
	own := make(chan answer, 1)
	if language != "en" {
		f.work.Go(func() {
			episodes, err := f.episodes(ctx, t, seasons, language)
			own <- answer{episodes, err}
		})
	} else {
		own <- answer{}
	}
	english, err := f.episodes(ctx, t, seasons, "en")
	if err != nil {
		return nil, err
	}
	english = slices.Clone(english) // Others may have the same answer in their hands.
	select {
	case translated := <-own:
		translate(english, translated.episodes) // Without an answer the English words stay.
	case <-time.After(patience):
	}
	videos := make([]map[string]any, len(english))
	for i, id := range numbersOf(english, otherNumbers[t.IMDB]) {
		videos[i] = english[i].video(t, id)
	}
	return videos, nil
}

func (f *Films) episodes(ctx context.Context, t title, seasons []int, language string) ([]episode, error) {
	use := seriesAge
	if !t.Continues {
		use = titleAge
	}
	name := fmt.Sprintf("episodes 3 %d %v %s", t.ID, seasons, language)
	return kept(ctx, f, name, use, func(ctx context.Context) ([]episode, error) {
		all, seen := []episode{}, map[number]bool{}
		for from := 0; from < len(seasons); from += seasonsAtOnce {
			var names []string
			for _, season := range seasons[from:min(from+seasonsAtOnce, len(seasons))] {
				names = append(names, "season/"+strconv.Itoa(season))
			}
			answer := map[string]any{}
			answers := make([]*struct {
				Episodes []episode `json:"episodes"`
			}, len(names))
			for i, name := range names {
				answer[name] = &answers[i]
			}
			err := f.ask(ctx, "/tv/"+strconv.Itoa(t.ID), url.Values{
				"language":           {language},
				"append_to_response": {strings.Join(names, ",")},
			}, &parts{answer})
			if err != nil {
				return nil, err
			}
			for _, season := range answers {
				if season == nil {
					return nil, errHole
				}
				for _, e := range season.Episodes {
					if key := (number{e.Season, e.Number}); !seen[key] {
						seen[key] = true
						all = append(all, e)
					}
				}
			}
		}
		return all, nil
	})
}

// Episode is the number of one episode at TMDB, by the season and the number that it has there. It is 0 if nobody knows.
func (f *Films) Episode(ctx context.Context, imdb string, season, number int) int {
	ctx, cancel := context.WithTimeout(ctx, f.wait.page)
	defer cancel()
	t, err := f.titleOf(ctx, "series", imdb)
	if err != nil {
		return 0
	}
	episodes, err := f.episodes(ctx, t, t.Seasons, "en")
	if err != nil {
		return 0
	}
	at := slices.IndexFunc(episodes, func(e episode) bool { return e.Season == season && e.Number == number })
	if at < 0 {
		return 0
	}
	return episodes[at].ID
}

// video is an episode the way add-ons write it. Its id is the one that streams and subtitles are asked with.
func (e episode) video(t title, id number) map[string]any {
	video := map[string]any{
		"id":      fmt.Sprintf("%s:%d:%d", t.IMDB, id.season, id.episode),
		"name":    e.Name,
		"season":  e.Season,
		"episode": e.Number,
	}
	for name, text := range map[string]string{
		"overview":  e.Text,
		"released":  moment(e.Aired, t.Evening),
		"thumbnail": picture("w780", e.Picture),
	} {
		if text != "" {
			video[name] = text
		}
	}
	return video
}

// translate puts the words of another language on the episodes. What has none there keeps the English ones.
func translate(episodes, own []episode) {
	byNumber := map[[2]int]episode{}
	for _, e := range own {
		byNumber[[2]int{e.Season, e.Number}] = e
	}
	for i := range episodes {
		e := &episodes[i]
		other := byNumber[[2]int{e.Season, e.Number}]
		if other.Name != "" && !noName.MatchString(other.Name) {
			e.Name = other.Name
		}
		if other.Text != "" {
			e.Text = other.Text
		}
	}
}

// parts reads the parts of an answer whose names are known only while asking.
type parts struct{ into map[string]any }

func (p *parts) UnmarshalJSON(data []byte) error {
	var all map[string]json.RawMessage
	if err := json.Unmarshal(data, &all); err != nil {
		return err
	}
	for name, part := range p.into {
		if text, found := all[name]; found {
			if err := json.Unmarshal(text, part); err != nil {
				return err
			}
		}
	}
	return nil
}
