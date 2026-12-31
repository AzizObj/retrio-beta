package noir

import (
	"cmp"
	"context"
	"encoding/json"
	"net/http"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

// The app opens a torrent by its link or its file as the title "bt:{hash}", and asks the add-on of its own server what is
// in it. This is that add-on. It knows nothing else: it reads no files of this computer, and it tells nobody the name of a
// film to find out more about it.

const (
	addonRoute   = "local-addon"
	torrentTitle = "bt:"
	// The app knows its own add-on by this name.
	addonManifest = `{"id":"org.stremio.local","version":"1.10.0","name":"Torrents","description":"Shows what is in a torrent that you open.",` +
		`"types":["movie","series","other"],"catalogs":[],"resources":[{"name":"meta","types":["other"],"idPrefixes":["bt:"]}]}`
	// A stranger made the torrent, and its page has to stay small. The longest series have about 1200 episodes.
	mostVideos = 5000
	// In bytes. A name has up to 255 letters, and many alphabets need two or three bytes for one.
	longestName = 1 << 10
	// The trackers are in the address of the player, behind every file.
	trackersRoom = 2000
)

var playableEnds = map[string]struct{}{
	".mkv": {}, ".mp4": {}, ".m4v": {}, ".avi": {}, ".mov": {}, ".wmv": {}, ".webm": {}, ".flv": {}, ".mpg": {}, ".mpeg": {},
	".ts": {}, ".m2ts": {}, ".vob": {}, ".ogv": {}, ".3gp": {}, ".vp8": {}, ".mp3": {}, ".flac": {},
}

type titlePage struct {
	ID     string      `json:"id"`
	Type   string      `json:"type"`
	Name   string      `json:"name"`
	Year   string      `json:"releaseInfo,omitempty"`
	Videos []pageVideo `json:"videos"`
	Hints  struct {
		// The app shows no list for a single film.
		OnlyVideo string `json:"defaultVideoId,omitempty"`
	} `json:"behaviorHints"`
}

type pageVideo struct {
	ID      string        `json:"id"`
	Name    string        `json:"title"`
	Season  *int          `json:"season,omitempty"`
	Episode *int          `json:"episode,omitempty"`
	Streams [1]pageStream `json:"streams"`
}

type pageStream struct {
	Hash     string   `json:"infoHash"`
	File     int      `json:"fileIdx"`
	Name     string   `json:"name"`
	About    string   `json:"description"`
	Trackers []string `json:"sources,omitempty"`
	Hints    struct {
		// The next episode comes from the same torrent.
		Group string `json:"bingeGroup"`
		Name  string `json:"filename"`
		Size  int64  `json:"videoSize"`
	} `json:"behaviorHints"`
}

// titlePages answers for the add-on and leaves everything else to next.
type titlePages struct {
	engines interface {
		EnsureEngine(hash string, options types.AddOptions) (types.Engine, error)
	}
	next http.Handler
}

func (p titlePages) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
	if parts[0] != addonRoute {
		p.next.ServeHTTP(w, r)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead || !addonOpen(parts[1:]) {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	switch parts[1] {
	case "manifest.json":
		_, _ = w.Write([]byte(addonManifest))
	case "stream":
		// Older accounts keep a description of this add-on that promises films from this computer.
		_, _ = w.Write([]byte(`{"streams":[]}`))
	case "meta":
		p.torrent(w, r, torrentOf(parts[3]))
	}
}

func (p titlePages) torrent(w http.ResponseWriter, r *http.Request, hash string) {
	ctx, cancel := context.WithTimeout(r.Context(), metadataTime)
	defer cancel()
	torrent, err := p.engines.EnsureEngine(hash, types.AddOptions{})
	if err == nil {
		err = torrent.Ready(ctx)
	}
	if err != nil {
		http.Error(w, "the torrent doesn't answer", http.StatusGatewayTimeout)
		return
	}
	page := newPage(hash, torrent.Stats(-1))
	if page == nil {
		http.Error(w, "nothing to play", http.StatusNotFound)
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]*titlePage{"meta": page})
}

// addonOpen allows what is in a torrent, and what the app asks every add-on.
func addonOpen(parts []string) bool {
	switch len(parts) {
	case 1:
		return parts[0] == "manifest.json"
	case 3:
		return parts[0] == "stream" || parts[0] == "meta" && torrentOf(parts[2]) != ""
	}
	return false
}

// torrentOf is the hash in bt:{hash}.json.
func torrentOf(name string) string {
	name, isTitle := strings.CutPrefix(strings.TrimSuffix(name, ".json"), torrentTitle)
	if !isTitle || !isTorrent(name) {
		return ""
	}
	return strings.ToLower(name)
}

// newPage is nil when there is nothing to play in the torrent.
func newPage(hash string, torrent *types.Stats) *titlePage {
	if torrent == nil {
		return nil
	}
	var trackers []string
	room := trackersRoom
	for _, source := range torrent.Sources {
		if room -= len(source.URL); room < 0 {
			break
		}
		trackers = append(trackers, source.URL)
	}
	var biggest int64
	for _, file := range torrent.Files {
		if isPlayable(file.Name) {
			biggest = max(biggest, file.Length)
		}
	}
	page := &titlePage{ID: torrentTitle + hash, Type: "other", Videos: []pageVideo{}}
	page.Name, page.Year = filmOf(torrent.Name[:min(len(torrent.Name), longestName)])
	numbered := false
	for index, file := range torrent.Files {
		if !isPlayable(file.Name) || isSample(file, biggest) || len(file.Name) > longestName {
			continue
		}
		if len(page.Videos) == mostVideos {
			break
		}
		stream := pageStream{Hash: hash, File: index, Name: "Torrent", About: file.Name, Trackers: trackers}
		stream.Hints.Group, stream.Hints.Name, stream.Hints.Size = page.ID, file.Name, file.Length
		video := pageVideo{ID: hash + "/" + strconv.Itoa(index), Name: nameOf(file.Name), Streams: [1]pageStream{stream}}
		if season, episode, found := episodeOf(file.Name); found {
			video.Season, video.Episode, numbered = &season, &episode, true
		}
		page.Videos = append(page.Videos, video)
	}
	switch {
	case len(page.Videos) == 0:
		return nil
	case len(page.Videos) == 1:
		page.Hints.OnlyVideo = page.Videos[0].ID
	case numbered:
		numberTheRest(page.Videos)
	}
	tellApart(page.Videos)
	return page
}

// tellApart gives files with one name, such as a film in two sizes, their whole names back.
func tellApart(videos []pageVideo) {
	used := map[string]int{}
	for _, video := range videos {
		used[video.Name]++
	}
	for i, video := range videos {
		if used[video.Name] > 1 {
			videos[i].Name = withoutEnd(video.Streams[0].About)
		}
	}
}

// numberTheRest puts what is no episode with the specials, or the app would hide it behind the seasons.
func numberTheRest(videos []pageVideo) {
	specials, last := 0, 0
	for _, video := range videos {
		if video.Season != nil && *video.Season == specials {
			last = max(last, *video.Episode)
		}
	}
	for i := range videos {
		if videos[i].Season == nil {
			last++
			episode := last
			videos[i].Season, videos[i].Episode = &specials, &episode
		}
	}
	slices.SortStableFunc(videos, func(a, b pageVideo) int {
		return cmp.Or(cmp.Compare(*a.Season, *b.Season), cmp.Compare(*a.Episode, *b.Episode))
	})
}

func isPlayable(name string) bool {
	_, playable := playableEnds[strings.ToLower(path.Ext(name))]
	return playable
}

// isSample knows the minute of a film that lies beside it to look at first.
func isSample(file types.FileInfo, biggest int64) bool {
	return file.Length < biggest/10 && strings.Contains(strings.ToLower(file.Name), "sample")
}

func withoutEnd(name string) string {
	if isPlayable(name) {
		return strings.TrimSuffix(name, path.Ext(name))
	}
	return name
}

var (
	dots = strings.NewReplacer(".", " ", "_", " ")
	// The group that made the file, at the beginning of its name.
	madeBy = regexp.MustCompile(`^\s*\[[^\]]*\]\s*`)
	// S01E02, 1x02 and "Name - 02". Not the 1920x1080 or the 5.1x264 of the picture and the sound.
	episodeNumber = regexp.MustCompile(`(?i)\bs(\d{1,2}) ?e(\d{1,4})(?:-?e\d{1,4})*(?:v\d)?(?:\D|$)|\b(\d{1,2})x(\d{2})(?:\D|$)| - (\d{2,3})(?:v\d)?(?: |$)`)
	// What follows the name of a film: a season, or something about the picture and where it comes from.
	details = regexp.MustCompile(`(?i)\bs\d{1,2}(?:\b|e\d)|\bseason \d|\b\d{1,2}x\d{2}\b| - \d{2,3}(?:v\d)?(?: |$)|` +
		`\b(?:\d{3,4}[pi]|4k|uhd|hdr|blu-?ray|b[dr]-?rip|web[- ]?(?:dl|rip)|hdtv|dvd(?:-?rip)?|remux|[xh] ?26[45]|hevc|av1|xvid)\b|\[`)
	years = regexp.MustCompile(`\b(?:19|20)\d\d\b`)
)

// readable is the name of a file without its end, its group, and the dots that stand for spaces.
func readable(file string) string {
	name := withoutEnd(file)
	if !strings.Contains(name, " ") {
		name = dots.Replace(name)
	}
	return strings.TrimSpace(madeBy.ReplaceAllString(name, ""))
}

func episodeOf(file string) (season, episode int, found bool) {
	parts := episodeNumber.FindStringSubmatch(readable(file))
	if parts == nil {
		return 0, 0, false
	}
	season, _ = strconv.Atoi(cmp.Or(parts[1], parts[3], "1"))
	episode, _ = strconv.Atoi(cmp.Or(parts[2], parts[4], parts[5]))
	return season, episode, true
}

// nameOf is the name of an episode, or of a film, out of the name of its file.
func nameOf(file string) string {
	name := readable(file)
	if number := episodeNumber.FindStringIndex(name); number != nil {
		if episode := withoutDetails(name[number[1]:]); episode != "" {
			return episode
		}
		return trimmed(name[:number[1]])
	}
	film, year := filmOf(file)
	if year != "" {
		film += " (" + year + ")"
	}
	return film
}

func withoutDetails(name string) string {
	if end := details.FindStringIndex(name); end != nil {
		name = name[:end[0]]
	}
	return trimmed(name)
}

func trimmed(name string) string {
	return strings.TrimLeft(strings.TrimRight(name, " -.(["), " -.")
}

// filmOf reads the name of a film and its year out of the name of a torrent. What it can't read stays as it is.
func filmOf(torrent string) (name, year string) {
	whole := readable(torrent)
	name = withoutDetails(whole)
	// The last one: Blade Runner 2049 is from 2017. At the beginning it is the name: 1917.
	if all := years.FindAllStringIndex(name, -1); len(all) > 0 && all[len(all)-1][0] > 0 {
		last := all[len(all)-1]
		year, name = name[last[0]:last[1]], name[:last[0]]
	}
	if name = trimmed(name); name == "" {
		return cmp.Or(whole, torrent), ""
	}
	return name, year
}
