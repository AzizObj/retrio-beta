package noir

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/anacrolix/torrent/bencode"
	"github.com/anacrolix/torrent/metainfo"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

func TestReadsTheNameOfAFilm(t *testing.T) {
	for torrent, want := range map[string][2]string{
		"Big.Buck.Bunny.2008.1080p.BluRay.x264-GROUP": {"Big Buck Bunny", "2008"},
		"Blade.Runner.2049.2017.2160p.UHD.mkv":        {"Blade Runner 2049", "2017"},
		"1917.2019.1080p.WEB-DL":                      {"1917", "2019"},
		"2012 (2009) [1080p]":                         {"2012", "2009"},
		"2001 A Space Odyssey":                        {"2001 A Space Odyssey", ""},
		"The_Film_720p":                               {"The Film", ""},
		"Some.Show.S02.1080p.WEBRip":                  {"Some Show", ""},
		"Some Show (2019) Season 1":                   {"Some Show", "2019"},
		"Some.Show.S01E05.Name.Of.It.mkv":             {"Some Show", ""},
		"[Group] Some Anime - 05 [1080p].mkv":         {"Some Anime", ""},
		"Sintel":                                      {"Sintel", ""},
		"Charlottes.Web.2006.WEB.DL":                  {"Charlottes Web", "2006"},
		"فيلم.2020.1080p":                             {"فيلم", "2020"},
		"1080p":                                       {"1080p", ""},
		"":                                            {"", ""},
	} {
		if name, year := filmOf(torrent); name != want[0] || year != want[1] {
			t.Errorf("%q: %q from %q, want %q", torrent, name, year, want)
		}
	}
}

func TestReadsTheNumberOfAnEpisode(t *testing.T) {
	for file, want := range map[string][2]int{
		"Some.Show.S01E05.1080p.mkv":          {1, 5},
		"some show s2 e11.mkv":                {2, 11},
		"Show.S01E05E06.mkv":                  {1, 5},
		"Show.S01E05v2.mkv":                   {1, 5},
		"Show_1x02_Name.avi":                  {1, 2},
		"[Group] Some Anime - 05 [1080p].mkv": {1, 5},
		"[Group] Some Anime - 112v2.mkv":      {1, 112},
		"Show.S00E01.Special.mkv":             {0, 1},
	} {
		if season, episode, found := episodeOf(file); !found || season != want[0] || episode != want[1] {
			t.Errorf("%q: %d, %d, %v", file, season, episode, found)
		}
	}
	for _, file := range []string{
		"Film.2019.1920x1080.mkv", "Film.DDP5.1x264.mkv", "Film - 2019.mkv", "Film.2008.1080p.mkv", "Class.of.S1.mkv", "film.mkv", "",
	} {
		if season, episode, found := episodeOf(file); found {
			t.Errorf("%q is no episode: %d, %d", file, season, episode)
		}
	}
}

func TestAFileHasTheNameOfItsEpisode(t *testing.T) {
	for file, want := range map[string]string{
		"Some.Show.S01E05.The.Name.Of.It.1080p.WEB-DL.x264-GRP.mkv": "The Name Of It",
		"Some Show - S01E05 - The Name.mkv":                         "The Name",
		"Some.Show.S01E05E06.Both.mkv":                              "Both",
		"Some.Show.S01E05v2.Again.mkv":                              "Again",
		"Some.Show.S01E05.1080p.mkv":                                "Some Show S01E05",
		"Some.Show.1x05.mkv":                                        "Some Show 1x05",
		"[Group] Some Anime - 05 [1080p].mkv":                       "Some Anime - 05",
		"A.First.Film.2019.720p.mp4":                                "A First Film (2019)",
		"Mr. Nobody.mkv":                                            "Mr. Nobody",
		"film.mkv":                                                  "film",
		".mkv":                                                      ".mkv",
	} {
		if got := nameOf(file); got != want {
			t.Errorf("%q: %q, want %q", file, got, want)
		}
	}
}

func TestFilesWithOneNameAreToldApart(t *testing.T) {
	page := testPage(types.FileInfo{Name: "Film.2019.720p.mkv", Length: 9}, types.FileInfo{Name: "Film.2019.1080p.mkv", Length: 9}, types.FileInfo{Name: "Other.2019.mkv", Length: 9})
	if a, b, c := page.Videos[0].Name, page.Videos[1].Name, page.Videos[2].Name; a != "Film.2019.720p" || b != "Film.2019.1080p" || c != "Other (2019)" {
		t.Errorf("got %q, %q, %q", a, b, c)
	}
}

func TestATorrentThatWantsAHugePage(t *testing.T) {
	torrent := &types.Stats{Name: strings.Repeat("n", 1<<20)}
	for i := range 100_000 {
		torrent.Files = append(torrent.Files, types.FileInfo{Name: strconv.Itoa(i) + ".mkv", Length: 1})
	}
	for i := range 1000 {
		torrent.Sources = append(torrent.Sources, types.Source{URL: "tracker:udp://" + strconv.Itoa(i) + strings.Repeat(".long", 30)})
	}
	torrent.Files[5].Name = strings.Repeat("n", 1<<20) + ".mkv"
	text, err := json.Marshal(newPage(testHash, torrent))
	if err != nil || len(text) > 16<<20 {
		t.Errorf("the page has %d MB, %v", len(text)>>20, err)
	}
}

func testPage(files ...types.FileInfo) *titlePage {
	return newPage(testHash, &types.Stats{Name: "A.Show.S01.1080p", Files: files})
}

func TestAFilmBesideItsSampleOpensAtOnce(t *testing.T) {
	page := testPage(types.FileInfo{Name: "read me.txt", Length: 5}, types.FileInfo{Name: "sample.mkv", Length: 50}, types.FileInfo{Name: "Film.MKV", Length: 1000})
	if page == nil || len(page.Videos) != 1 || page.Hints.OnlyVideo != testHash+"/2" {
		t.Fatalf("got %+v", page)
	}
	if stream := page.Videos[0].Streams[0]; stream.File != 2 || stream.Hash != testHash || stream.Hints.Name != "Film.MKV" || stream.Hints.Size != 1000 {
		t.Errorf("got %+v", stream)
	}
}

func TestEveryFileOfASeasonHasAPlace(t *testing.T) {
	page := testPage(types.FileInfo{Name: "A.Show.S01E02.mkv", Length: 9}, types.FileInfo{Name: "Behind it.mkv", Length: 9}, types.FileInfo{Name: "A.Show.S01E01.The.First.1080p.mkv", Length: 9},
		types.FileInfo{Name: "A.Show.S00E01.mkv", Length: 9}, types.FileInfo{Name: "A sample of it.mkv", Length: 8})
	var places []string
	for _, video := range page.Videos {
		places = append(places, fmt.Sprintf("%d:%d %s", *video.Season, *video.Episode, video.Name))
	}
	if got := strings.Join(places, ", "); got != "0:1 A Show S00E01, 0:2 Behind it, 0:3 A sample of it, 1:1 The First, 1:2 A Show S01E02" {
		t.Errorf("got %s", got)
	}
	if page.Name != "A Show" || page.Hints.OnlyVideo != "" {
		t.Errorf("got %q, %q", page.Name, page.Hints.OnlyVideo)
	}
}

func TestATorrentWithNothingToPlayHasNoPage(t *testing.T) {
	if page := testPage(types.FileInfo{Name: "game.exe", Length: 9}); page != nil {
		t.Errorf("got %+v", page)
	}
	if page := newPage(testHash, nil); page != nil {
		t.Errorf("got %+v", page)
	}
}

// What the app asks after somebody pasted a magnet link or opened a torrent file.
func TestTheAppFindsWhatIsInATorrent(t *testing.T) {
	info := metainfo.Info{Name: "A.Show.S01.1080p", PieceLength: 64 << 10, Pieces: make([]byte, 20), Files: []metainfo.FileInfo{
		{Path: []string{"A.Show.S01E01.mkv"}, Length: 1000}, {Path: []string{"notes.txt"}, Length: 10}, {Path: []string{"Extras", "A.Show.S01E02.mkv"}, Length: 1000},
	}}
	var torrent metainfo.MetaInfo
	var err error
	if torrent.InfoBytes, err = bencode.Marshal(info); err != nil {
		t.Fatal(err)
	}
	torrent.Announce = "udp://tracker.example:1337/announce"
	var file strings.Builder
	if err := torrent.Write(&file); err != nil {
		t.Fatal(err)
	}
	address, _ := startTest(t, 0)
	r, _ := http.NewRequest("POST", address+"/create", strings.NewReader(fmt.Sprintf(`{"blob":"%x"}`, file.String())))
	r.Header.Set(tokenHeader, testToken)
	r.Header.Set("Origin", testOrigin)
	answer, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.Copy(io.Discard, answer.Body)
	_ = answer.Body.Close()

	hash := torrent.HashInfoBytes().HexString()
	code, body := get(t, address+"/local-addon/meta/other/bt%3A"+hash+".json", testToken)
	var got struct{ Meta titlePage }
	if err := json.Unmarshal([]byte(body), &got); code != 200 || err != nil {
		t.Fatalf("%d %s %v", code, body, err)
	}
	if got.Meta.ID != "bt:"+hash || got.Meta.Name != "A Show" || len(got.Meta.Videos) != 2 {
		t.Fatalf("got %+v", got.Meta)
	}
	for i, index := range []int{0, 2} {
		video := got.Meta.Videos[i]
		if stream := video.Streams[0]; *video.Season != 1 || *video.Episode != i+1 || stream.File != index || stream.Hash != hash ||
			strings.Join(stream.Trackers, " ") != "tracker:udp://tracker.example:1337/announce" {
			t.Errorf("episode %d: %+v", i+1, video)
		}
	}
	if code, body := get(t, address+"/local-addon/manifest.json", testToken); code != 200 || !json.Valid([]byte(body)) {
		t.Errorf("the add-on: %d %s", code, body)
	}
	if code, body := get(t, address+"/local-addon/stream/movie/tt0032138.json", testToken); code != 200 || body != `{"streams":[]}` {
		t.Errorf("films of this computer: %d %s", code, body)
	}
}

// A collection of a whole series can have hundreds of thousands of pieces, and its file is larger than the films' pages.
func TestALargeTorrentFileOpens(t *testing.T) {
	const pieces = 300_000
	info := metainfo.Info{Name: "Large", PieceLength: 1 << 20, Pieces: make([]byte, pieces*20), Files: []metainfo.FileInfo{
		{Path: []string{"Large.S01E01.mkv"}, Length: pieces << 20},
	}}
	var torrent metainfo.MetaInfo
	var err error
	if torrent.InfoBytes, err = bencode.Marshal(info); err != nil {
		t.Fatal(err)
	}
	var file bytes.Buffer
	if err := torrent.Write(&file); err != nil {
		t.Fatal(err)
	}
	address, _ := startTest(t, 0)
	r, _ := http.NewRequest("POST", address+"/create", strings.NewReader(fmt.Sprintf(`{"blob":"%x"}`, file.Bytes())))
	r.Header.Set(tokenHeader, testToken)
	r.Header.Set("Origin", testOrigin)
	answer, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = answer.Body.Close() }()
	if text, _ := io.ReadAll(answer.Body); answer.StatusCode != http.StatusOK {
		t.Errorf("%d MB: %d %.200s", file.Len()>>20, answer.StatusCode, text)
	}
}
