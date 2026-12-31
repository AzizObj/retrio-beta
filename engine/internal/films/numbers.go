package films

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
)

// Streams and subtitles are asked with the number that an episode has at IMDb. TMDB counts some series another way, mostly
// anime: one long season where others have many. For those the table says which number the others know. It has only what was
// compared episode by episode; a guess would open another episode, and nobody would see why.
//
//go:embed numbers.json
var numbersFile []byte

// stretch is a row of episodes that both count one after the other: from an episode of TMDB on, so many of them are the ones
// from another number on. A count of 0 is a row that still grows: the new ones of its season go on in it. If the others began
// a new season by then, they know no such number, and nothing wrong opens.
type stretch struct{ season, from, count, theirSeason, theirFrom int }

func (s stretch) has(e episode) bool {
	return e.Season == s.season && e.Number >= s.from && (s.count == 0 || e.Number < s.from+s.count)
}

func (s *stretch) UnmarshalJSON(data []byte) error {
	var five [5]int
	if err := json.Unmarshal(data, &five); err != nil {
		return err
	}
	*s = stretch{five[0], five[1], five[2], five[3], five[4]}
	if s.season < 0 || s.from < 1 || s.count < 0 || s.theirSeason < 0 || s.theirFrom < 1 {
		return fmt.Errorf("no stretch of episodes: %v", five)
	}
	return nil
}

// otherNumbers is the table, by the number of the series at IMDb.
var otherNumbers = mustRead(numbersFile)

func mustRead(data []byte) map[string][]stretch {
	table := map[string][]stretch{}
	if err := json.Unmarshal(data, &table); err != nil {
		panic("numbers.json: " + err.Error()) // It is part of the program, and a test reads it.
	}
	return table
}

// number is a season and an episode in it.
type number struct{ season, episode int }

// numbersOf gives every episode the number that the others know. What the table says was compared, so it goes first: a special
// that TMDB counts with a number that is taken by then goes to the end of its season. If an episode of a season has no number
// left, the table is older than the series, and TMDB's own numbers are the smaller mistake.
func numbersOf(episodes []episode, table []stretch) []number {
	own, theirs := make([]number, len(episodes)), make([]number, len(episodes))
	for i, e := range episodes {
		own[i] = number{e.Season, e.Number}
	}
	taken, last := map[number]bool{}, 0
	take := func(i int, n number) bool {
		isFree := !taken[n]
		theirs[i], taken[n] = n, true
		if n.season == 0 {
			last = max(last, n.episode)
		}
		return isFree
	}
	var rest, specials []int
	for i, e := range episodes {
		if at := slices.IndexFunc(table, func(s stretch) bool { return s.has(e) }); at < 0 {
			rest = append(rest, i)
		} else if s := table[at]; !take(i, number{s.theirSeason, s.theirFrom + e.Number - s.from}) {
			return own
		}
	}
	for _, i := range rest {
		if own[i].season == 0 && taken[own[i]] {
			specials = append(specials, i)
		} else if !take(i, own[i]) {
			return own
		}
	}
	for _, i := range specials {
		take(i, number{0, last + 1})
	}
	return theirs
}
