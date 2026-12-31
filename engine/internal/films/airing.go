package films

import "time"

// TMDB tells the day of an episode, and not the hour. The app announces an episode, and goes on to it, from the moment that
// is written on it. So the moment here is one when it is out for certain: a little late is better than an episode that
// nobody can watch yet.
const (
	// The large services give out an episode for the whole world at once, in the night of California.
	nightOfCalifornia = 8
	// An evening in Europe. It is good for a country that isn't here as well.
	usualEvening = 21
)

// The numbers that TMDB has for those services: Netflix, Prime Video, Disney+, Apple TV+, Hulu, Paramount+ and Peacock.
var atOnceEverywhere = map[int]bool{213: true, 1024: true, 2739: true, 2552: true, 453: true, 4330: true, 3353: true}

// When it is nine or ten in the evening there, in the hours of London from the beginning of the same day. America has its
// evening on the next day of London.
var evenings = map[string]int{
	"US": 26, "CA": 26, "MX": 27, "BR": 24, "AR": 24, "CO": 26,
	"GB": 21, "IE": 21, "FR": 20, "DE": 20, "ES": 21, "IT": 20, "SE": 20, "NO": 20, "DK": 20,
	"TR": 18, "SA": 18, "EG": 19, "AE": 17, "SY": 18, "LB": 19, "KW": 18, "RU": 18, "IN": 16,
	// Most anime comes late in the night, and Japan counts that to the evening.
	"JP": 17, "KR": 14, "CN": 13, "TW": 14, "TH": 15, "AU": 11, "NZ": 9,
}

func (a *answerTitle) evening() int {
	for _, network := range a.Networks {
		if atOnceEverywhere[network.ID] {
			return nightOfCalifornia
		}
	}
	for _, country := range a.Countries {
		if hours, known := evenings[country]; known {
			return hours
		}
	}
	return usualEvening
}

// moment is a day the way add-ons write it, with the hour. It is empty if there is no day.
func moment(day string, hours int) string {
	at, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return ""
	}
	return at.Add(time.Duration(hours) * time.Hour).Format("2006-01-02T15:04:05.000Z")
}
