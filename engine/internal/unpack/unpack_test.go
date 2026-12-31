package unpack

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"math"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	lzstring "github.com/daku10/go-lz-string"
	"github.com/nwaples/rardecode/v2"
)

// station is our handler behind a real server, and what the app does with it.
type station struct {
	*testing.T
	*httptest.Server
	handler *Handler
	dir     string
	room    int64
}

func newStation(t *testing.T, onlyPublic bool) *station {
	s := &station{T: t, dir: filepath.Join(t.TempDir(), "unpacked"), room: 1 << 40}
	s.handler = New(Config{Dir: s.dir, Room: func() int64 { return s.room }, OnlyPublic: onlyPublic})
	s.Server = httptest.NewServer(s.handler.Before(http.NotFoundHandler()))
	t.Cleanup(func() { s.Close(); s.handler.Close() })
	return s
}

func (s *station) create(kind string, body any) string {
	s.Helper()
	text, _ := json.Marshal(body)
	r, err := http.Post(s.URL+"/"+kind+"/create", "application/json", bytes.NewReader(text))
	if err != nil {
		s.Fatal(err)
	}
	defer r.Body.Close()
	var answer struct{ Key string }
	if err := json.NewDecoder(r.Body).Decode(&answer); err != nil || answer.Key == "" {
		s.Fatalf("create: %d %v", r.StatusCode, err)
	}
	return s.URL + "/" + kind + "/stream?key=" + answer.Key
}

func get(t *testing.T, address, span string) (*http.Response, []byte) {
	t.Helper()
	r, _ := http.NewRequest(http.MethodGet, address, nil)
	r.Header.Set("User-Agent", "a player")
	if span != "" {
		r.Header.Set("Range", "bytes="+span)
	}
	response, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	data, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatalf("%s of the film broke off after %d bytes: %v", span, len(data), err)
	}
	return response, data
}

// watch reads the whole film and some pieces of it.
func (s *station) watch(address string, want []byte) {
	s.Helper()
	r, data := get(s.T, address, "")
	if r.StatusCode != http.StatusOK || !bytes.Equal(data, want) {
		s.Fatalf("the film is wrong: %d, %d bytes instead of %d; %.200q", r.StatusCode, len(data), len(want), data)
	}
	for _, span := range [][2]int{{0, 0}, {0, 99}, {len(want) / 2, len(want)/2 + 70_000}, {len(want) - 500, len(want) - 1}} {
		r, data := get(s.T, address, fmt.Sprintf("%d-%d", span[0], span[1]))
		if r.StatusCode != http.StatusPartialContent || !bytes.Equal(data, want[span[0]:span[1]+1]) {
			s.Fatalf("%v of the film is wrong: %d", span, r.StatusCode)
		}
	}
}

func TestRarVolumesAreRight(t *testing.T) {
	want := []entry{{"film/readme.txt", film(900)}, {"film/a film.mkv", film(400_000)}, {"film/end.txt", film(10)}}
	for name, volumes := range map[string][][]byte{"4": rar4(64<<10, want...), "5": rar5(64<<10, want...)} {
		files := fstest.MapFS{}
		for i, v := range volumes {
			files[fmt.Sprintf("film.part%02d.rar", i+1)] = &fstest.MapFile{Data: v}
		}
		r, err := rardecode.OpenReader("film.part01.rar", rardecode.FileSystem(fs.FS(files)))
		if err != nil {
			t.Fatalf("version %s: %v", name, err)
		}
		for _, e := range want {
			h, err := r.Next()
			if err != nil {
				t.Fatalf("version %s: %v", name, err)
			}
			if data, err := io.ReadAll(r); err != nil || h.Name != e.name || !bytes.Equal(data, e.data) {
				t.Errorf("version %s: %s: %v", name, h.Name, err)
			}
		}
		_ = r.Close()
	}
}

func TestStoredFilms(t *testing.T) {
	data := film(3_000_000)
	entries := []entry{{"readme.txt", film(500)}, {"A Film (2026).mkv", data}, {"sample.mkv", film(2000)}}
	kinds := map[string]struct {
		kind    string
		volumes [][]byte
	}{
		"rar 4":            {"rar", rar4(1<<40, entries...)},
		"rar 4 in volumes": {"rar", rar4(200_000, entries...)},
		"rar 5":            {"rar", rar5(1<<40, entries...)},
		"rar 5 in volumes": {"rar", rar5(200_000, entries...)},
		"zip":              {"zip", [][]byte{zipped(t, zip.Store, entries...)}},
		"tar":              {"tar", [][]byte{tarred(t, entries...)}},
		"cut zip":          {"zip", cut(zipped(t, zip.Store, entries...), 700_000)},
	}
	for name, k := range kinds {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			shop, s := newShop(t), newStation(t, false)
			var urls []any
			for i, v := range k.volumes {
				urls = append(urls, []any{shop.add(fmt.Sprintf("%d", i), v), len(v)})
			}
			address := s.create(k.kind, urls)
			if n := shop.requests(); n != 0 {
				t.Errorf("%d requests before anybody watches", n)
			}
			s.watch(address, data)
			if agent := shop.agent.Load(); agent != "a player" {
				t.Errorf("the server saw %q", agent)
			}
			if files, _ := os.ReadDir(s.dir); len(files) > 0 {
				t.Errorf("%d files were written", len(files))
			}
		})
	}
}

func cut(data []byte, size int) [][]byte {
	var parts [][]byte
	for len(data) > size {
		parts = append(parts, data[:size])
		data = data[size:]
	}
	return append(parts, data)
}

func TestAStartNeedsLittle(t *testing.T) {
	data := film(40_000_000)
	volumes := rar5(500_000, entry{"film.mkv", data})
	shop, s := newShop(t), newStation(t, false)
	var urls []string
	for i, v := range volumes {
		urls = append(urls, shop.add(fmt.Sprintf("film.part%03d.rar", i+1), v))
	}
	address := s.create("rar", urls)
	if _, got := get(t, address, "0-999"); !bytes.Equal(got, data[:1000]) {
		t.Fatal("wrong bytes")
	}
	if n := shop.requests(); n > 5 {
		t.Errorf("%d requests to start a film in %d volumes", n, len(volumes))
	}
	before := shop.requests()
	if _, got := get(t, address, "30000000-30000999"); !bytes.Equal(got, data[30_000_000:30_001_000]) {
		t.Fatal("wrong bytes after a jump")
	}
	if n := shop.requests() - before; n > 2 {
		t.Errorf("%d requests for a jump", n)
	}
	if sent := shop.sent.Load(); sent > 3_000_000 {
		t.Errorf("%d bytes were downloaded for 2000", sent)
	}
}

func TestCompressedFilms(t *testing.T) {
	data := bytes.Repeat(film(100_000), 12)
	entries := []entry{{"readme.txt", film(500)}, {"film.mkv", data}}
	kinds := map[string]struct {
		kind string
		data []byte
	}{
		"zip": {"zip", zipped(t, zip.Deflate, entries...)},
		"tgz": {"tgz", gzipped(tarred(t, entries...))},
	}
	for name, k := range kinds {
		t.Run(name, func(t *testing.T) {
			shop, s := newShop(t), newStation(t, false)
			address := s.create(k.kind, map[string]any{"urls": []string{shop.add("a", k.data)}})
			if r, err := http.Head(address); err != nil || r.ContentLength != int64(len(data)) {
				t.Errorf("how big is it? %v, %v", r, err)
			}
			if files, _ := os.ReadDir(s.dir); len(files) != 0 {
				t.Error("it is unpacked although nobody watches")
			}
			s.watch(address, data)
			files, _ := os.ReadDir(s.dir)
			if len(files) != 1 {
				t.Fatalf("%d files on the disk", len(files))
			}
			s.handler.films.tidy(time.Now().Add(keepTime - time.Second))
			time.Sleep(50 * time.Millisecond)
			if files, _ := os.ReadDir(s.dir); len(files) != 1 {
				t.Error("the film is gone too early")
			}
			s.handler.films.tidy(time.Now().Add(keepTime + time.Second))
			if !soon(func() bool { files, _ := os.ReadDir(s.dir); return len(files) == 0 }) {
				t.Error("the film stays on the disk")
			}
			s.watch(address, data) // It is unpacked again.
			s.room = 1000
			s.handler.films.tidy(time.Now().Add(keepTime + time.Second))
			soon(func() bool { files, _ := os.ReadDir(s.dir); return len(files) == 0 })
			if r, _ := get(t, address, ""); r.StatusCode != http.StatusInsufficientStorage {
				t.Errorf("a full disk: %d", r.StatusCode)
			}
		})
	}
}

func soon(what func() bool) bool {
	for range 100 {
		if what() {
			return true
		}
		time.Sleep(20 * time.Millisecond)
	}
	return false
}

func TestSevenZip(t *testing.T) {
	folder := filepath.Join(os.Getenv("GOPATH"), "pkg/mod/github.com/bodgit/sevenzip@v1.6.5/testdata")
	if _, err := os.Stat(folder); err != nil {
		t.Skip("the files of the library aren't here")
	}
	shop, s := newShop(t), newStation(t, false)
	for _, names := range [][]string{{"copy.7z"}, {"lzma.7z"}, {"lzma2.7z"}, {"multi.7z.002", "multi.7z.001", "multi.7z.003", "multi.7z.004", "multi.7z.005", "multi.7z.006"}} {
		var urls []string
		for _, name := range names {
			data, err := os.ReadFile(filepath.Join(folder, name))
			if err != nil {
				t.Fatal(err)
			}
			urls = append(urls, shop.add(name, data))
		}
		address := s.create("7zip", urls)
		r, data := get(t, address, "")
		if r.StatusCode != http.StatusOK || len(data) < 1000 {
			t.Errorf("%s: %d, %d bytes: %.100q", names[0], r.StatusCode, len(data), data)
		}
		if _, half := get(t, address, fmt.Sprintf("%d-", len(data)/2)); !bytes.Equal(half, data[len(data)/2:]) {
			t.Errorf("%s: a jump leads somewhere else", names[0])
		}
	}
}

func TestTheRightFile(t *testing.T) {
	one, two, big := film(5000), film(6000), film(9000)
	entries := []entry{{"Show S01E01.mkv", one}, {"Show S01E02.mkv", two}, {"notes.txt", film(20_000)}, {"Extra.mkv", big}}
	for _, kind := range []string{"rar", "zip", "tar", "tgz"} {
		var archive []byte
		switch kind {
		case "rar":
			archive = rar5(1<<40, entries...)[0]
		case "zip":
			archive = zipped(t, zip.Deflate, entries...)
		case "tar":
			archive = tarred(t, entries...)
		case "tgz":
			archive = gzipped(tarred(t, entries...))
		}
		shop, s := newShop(t), newStation(t, false)
		urls := []string{shop.add("show", archive)}
		address := s.create(kind, urls)
		for options, want := range map[string][]byte{
			`{"fileIdx":1}`: two, `{"fileMustInclude":["s01e02"]}`: two, `{"fileMustInclude":["/s01e02/i"]}`: two,
			`{"fileIdx":3,"fileMustInclude":["S01E01"]}`: one, `{"fileMustInclude":["(broken"],"fileIdx":0}`: one,
			`{"fileIdx":3}`: big, `{"fileMustInclude":["S01E07"]}`: nil, `{"fileIdx":50}`: nil,
		} {
			r, got := get(t, address+"&o="+url.QueryEscape(options), "")
			if want == nil && r.StatusCode != http.StatusNotFound {
				t.Errorf("%s: %s gives %d, %d bytes, instead of nothing", kind, options, r.StatusCode, len(got))
			}
			if want != nil && !bytes.Equal(got, want) {
				t.Errorf("%s: %s gives %d bytes instead of %d", kind, options, len(got), len(want))
			}
		}
		if _, got := get(t, address, ""); kind != "tgz" && !bytes.Equal(got, big) || kind == "tgz" && !bytes.Equal(got, one) {
			t.Errorf("%s: without a choice it gives %d bytes", kind, len(got))
		}
		text, _ := json.Marshal(map[string]any{"urls": urls, "fileIdx": 1})
		packed, _ := lzstring.CompressToEncodedURIComponent(string(text))
		if _, got := get(t, s.URL+"/"+kind+"/create?lz="+packed, ""); !bytes.Equal(got, two) {
			t.Errorf("%s: a packed address gives %d bytes", kind, len(got))
		}
	}
}

func TestServersThatFail(t *testing.T) {
	data := film(2_000_000)
	archive := rar5(1<<40, entry{"film.mkv", data})[0]
	var asked int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch asked++; {
		case asked%3 == 1:
			http.Error(w, "busy", http.StatusServiceUnavailable)
		case asked%3 == 2: // Breaks off in the middle.
			http.ServeContent(&short{w, 300_000}, r, "", time.Time{}, bytes.NewReader(archive))
		default:
			http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(archive))
		}
	}))
	defer server.Close()
	s := newStation(t, false)
	s.watch(s.create("rar", []string{server.URL}), data)

	whole := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write(archive) }))
	defer whole.Close()
	shop := newShop(t)
	for name, address := range map[string]string{
		"no parts": whole.URL, "gone": shop.URL + "/secret-key/none.rar", "no archive": shop.add("text", film(100_000)),
		"empty": shop.add("empty", nil), "no address": "file:///C:/Windows/win.ini", "a folder": `\\server\share\a.rar`,
	} {
		r, text := get(t, s.create("rar", []string{address}), "")
		if r.StatusCode < 400 {
			t.Errorf("%s: %d", name, r.StatusCode)
		}
		if strings.Contains(string(text), "secret-key") || strings.Contains(string(text), "127.0.0.1") {
			t.Errorf("%s: the answer tells the address: %s", name, text)
		}
	}
}

type short struct {
	http.ResponseWriter
	left int
}

func (s *short) Write(p []byte) (int, error) {
	if s.left < len(p) {
		panic(http.ErrAbortHandler)
	}
	s.left -= len(p)
	return s.ResponseWriter.Write(p)
}

func TestAddressesInTheHomeNetwork(t *testing.T) {
	shop := newShop(t)
	archive := shop.add("a.rar", rar5(1<<40, entry{"film.mkv", film(1000)})[0])
	s := newStation(t, true)
	for _, address := range []string{archive, "http://192.168.1.1/a.rar", "http://[::1]/a.rar", "http://localhost/a.rar"} {
		if r, _ := get(t, s.create("rar", []string{address}), ""); r.StatusCode != http.StatusBadGateway {
			t.Errorf("%s: %d", address, r.StatusCode)
		}
	}
	news := newNewsServer(t, "", "")
	body := map[string]any{"servers": []string{news.address(2)}, "nzbUrl": archive}
	if r, _ := get(t, s.create("nzb", body), ""); r.StatusCode != http.StatusBadGateway {
		t.Errorf("a list of articles at home: %d", r.StatusCode)
	}
	if n := shop.requests(); n != 0 {
		t.Errorf("%d requests reached the home network", n)
	}
}

func TestOnlyWhatWasAsked(t *testing.T) {
	s := newStation(t, false)
	for _, path := range []string{"/rar/stream", "/rar/stream?key=x", "/rar", "/rar/delete", "/nzb/stream/x/y/z", "/tgz/create", "/tgz/create?lz=AAAA"} {
		if r, _ := get(t, s.URL+path, ""); r.StatusCode != http.StatusNotFound && r.StatusCode != http.StatusBadRequest {
			t.Errorf("%s: %d", path, r.StatusCode)
		}
	}
	for _, body := range []string{"", "[]", "{}", `{"urls":[]}`, `"x"`, "[" + strings.Repeat(`"a",`, maxVolumes) + `"a"]`, `["` + strings.Repeat("a", maxBody) + `"]`} {
		r, err := http.Post(s.URL+"/rar/create", "application/json", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		_ = r.Body.Close()
		if r.StatusCode != http.StatusBadRequest {
			t.Errorf("%.20q: %d", body, r.StatusCode)
		}
	}
	for i := range 3 * maxBoxes {
		s.create("zip", []string{fmt.Sprintf("http://example.com/%d", i)})
	}
	if n := len(s.handler.boxes); n > maxBoxes {
		t.Errorf("%d archives are remembered", n)
	}
}

func TestDamagedArchives(t *testing.T) {
	entries := []entry{{"a.txt", film(100)}, {"film.mkv", film(3000)}}
	good := map[string][]byte{
		"rar": rar5(1<<40, entries...)[0], "rar4": rar4(1<<40, entries...)[0], "zip": zipped(t, zip.Deflate, entries...),
		"tar": tarred(t, entries...), "tgz": gzipped(tarred(t, entries...)),
	}
	if data, err := os.ReadFile(filepath.Join(os.Getenv("GOPATH"), "pkg/mod/github.com/bodgit/sevenzip@v1.6.5/testdata/lzma.7z")); err == nil && len(data) < 1<<20 {
		good["7zip"] = data
	}
	random := film(8 * 400)
	for name, data := range good {
		kind := strings.TrimSuffix(name, "4")
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			for i := range 400 {
				bad := bytes.Clone(data)
				for j := range 1 + i%3 {
					bad[(int(random[8*i+2*j])<<8|int(random[8*i+2*j+1]))%min(len(bad), 400)] = random[8*i+6]
				}
				if i%10 == 0 {
					bad = bad[:len(bad)*i/400]
				}
				src := memory(bad)
				items, err := safely(func() ([]item, error) {
					return new(Handler).openArchive(t.Context(), kind, []source{src}, "", choice{index: -1})
				})
				if err != nil {
					continue
				}
				for _, it := range items {
					if it.unpack == nil {
						_, _ = io.Copy(io.Discard, io.LimitReader(&joinedReader{ctx: t.Context(), joined: join(it.parts)}, 1<<20))
						continue
					}
					_, _ = safely(func() (any, error) {
						r, err := it.unpack(t.Context())
						if err == nil {
							_, _ = io.Copy(io.Discard, io.LimitReader(r, 1<<20))
							_ = r.Close()
						}
						return nil, err
					})
				}
			}
		})
	}
}

// TestNothingStaysOpen reads the way the libraries do: many small pieces.
func TestNothingStaysOpen(t *testing.T) {
	data := film(12_000_000)
	entries := []entry{{"a.txt", film(300)}, {"film.mkv", data}, {"b.txt", film(300)}}
	for kind, archive := range map[string][]byte{"zip": zipped(t, zip.Store, entries...), "tar": tarred(t, entries...)} {
		shop := newShop(t)
		var volumes []source
		for i, v := range cut(archive, 7_000_000) {
			file, err := newWebFile(newClient(false), "", shop.add(fmt.Sprint(i), v))
			if err != nil {
				t.Fatal(err)
			}
			volumes = append(volumes, file)
		}
		items, err := new(Handler).openArchive(t.Context(), kind, volumes, "", choice{index: -1})
		if err != nil {
			t.Fatalf("%s: %v", kind, err)
		}
		film, _ := choice{index: -1}.pick(items)
		for i := range 20 {
			r, err := join(film.parts).open(t.Context(), int64(i)*500_000, 1000)
			if err != nil {
				t.Fatalf("%s: %v", kind, err)
			}
			if got, err := io.ReadAll(r); err != nil || !bytes.Equal(got, data[i*500_000:i*500_000+1000]) {
				t.Errorf("%s: piece %d is wrong: %v", kind, i, err)
			}
			_ = r.Close()
		}
		if !soon(func() bool { return shop.open.Load() == 0 }) {
			t.Errorf("%s: %d answers stay open", kind, shop.open.Load())
		}
		if sent := shop.sent.Load(); sent > 2_000_000 {
			t.Errorf("%s: %d bytes were sent for 20000", kind, sent)
		}
	}
}

func TestManyVolumes(t *testing.T) {
	data := film(3_000_000)
	volumes := rar5(10_000, entry{"film.mkv", data})
	if len(volumes) < 250 {
		t.Fatalf("only %d volumes", len(volumes))
	}
	shop, s := newShop(t), newStation(t, false)
	var named, nameless []string
	for i, v := range volumes {
		named = append(named, shop.add(fmt.Sprintf("film.part%03d.rar", i+1), v))
	}
	for i, v := range volumes {
		nameless = append(nameless, shop.add(fmt.Sprintf("%x", i*7919), v))
	}
	address := s.create("rar", named)
	if _, got := get(t, address, "2000000-2000999"); !bytes.Equal(got, data[2_000_000:2_001_000]) {
		t.Error("wrong bytes")
	}
	if n := shop.requests(); n > 6 {
		t.Errorf("%d requests for a piece of a film in %d volumes", n, len(volumes))
	}
	s.watch(address, data)
	// Two in the middle are at the wrong place, and only what is in them says so.
	nameless[70], nameless[200] = nameless[200], nameless[70]
	s.watch(s.create("rar", nameless), data)
}

func TestVolumesThatLieAboutTheirSize(t *testing.T) {
	list := func(before, after bool, packed int64) []rarFile {
		return []rarFile{{name: "film.mkv", stored: true, before: before, after: after, packed: packed, size: 199}}
	}
	for _, sizes := range [][3]int64{{100, 0, 100}, {-1, 100, 100}, {100, -1, 100}, {199, 0, 0}, {math.MaxInt64, math.MaxInt64, 201}} {
		if oneFile(list(false, true, sizes[0]), list(true, true, sizes[1]), list(true, false, sizes[2]), 128, true) != nil {
			t.Errorf("believed %v", sizes)
		}
	}
}

func TestLinksThatLeadElsewhere(t *testing.T) {
	data := film(3_000_000)
	shop, s := newShop(t), newStation(t, false)
	var urls []string
	for i, v := range rar5(500_000, entry{"film.mkv", data}) {
		shop.add(fmt.Sprintf("film.part%d.rar", i+1), v)
		urls = append(urls, fmt.Sprintf("%s/leads-to/film.part%d.rar", shop.URL, i+1))
	}
	address := s.create("rar", urls)
	s.watch(address, data)
	before := shop.requests()
	for range 5 {
		if _, got := get(t, address, "1700000-1700999"); !bytes.Equal(got, data[1_700_000:1_701_000]) {
			t.Fatal("wrong bytes")
		}
	}
	if n := shop.requests() - before; n != 5 {
		t.Errorf("%d requests for 5 pieces: the way is known", n)
	}
	// The place it led to is gone, and the link leads to a new one.
	file, err := newWebFile(newClient(false), "", shop.URL+"/leads-to/film.part1.rar")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.prepare(t.Context()); err != nil {
		t.Fatal(err)
	}
	file.direct = shop.URL + "/used-up"
	if r, err := file.open(t.Context(), 100_000, 10); err != nil {
		t.Errorf("a link that was used up is the end: %v", err)
	} else {
		_ = r.Close()
	}
}

func TestArchivesThatLie(t *testing.T) {
	var big bytes.Buffer
	w := zip.NewWriter(&big)
	f, err := w.CreateRaw(&zip.FileHeader{Name: "film.mkv", Method: zip.Store, CompressedSize64: 1 << 40, UncompressedSize64: 1 << 40})
	if err != nil {
		t.Fatal(err)
	}
	_, _ = f.Write(film(5000))
	_ = w.Close()
	huge := bytes.NewBuffer(nil)
	w = zip.NewWriter(huge)
	if f, err = w.CreateRaw(&zip.FileHeader{Name: "film.mkv", Method: zip.Deflate, CompressedSize64: 5000, UncompressedSize64: 1 << 63}); err != nil {
		t.Fatal(err)
	}
	_, _ = f.Write(film(5000))
	_ = w.Close()
	shop, s := newShop(t), newStation(t, false)
	for name, archive := range map[string]struct {
		kind string
		data []byte
	}{
		"more than there is":  {"zip", big.Bytes()},
		"more than can be":    {"zip", huge.Bytes()},
		"nothing but zeros":   {"tgz", gzipped(tarred(t, entry{"a.txt", make([]byte, 120_000_000)}, entry{"film.mkv", film(5000)}))},
		"a film out of zeros": {"tgz", gzipped(tarred(t, entry{"film.mkv", make([]byte, 60_000_000)}))},
	} {
		r, _ := get(t, s.create(archive.kind, []string{shop.add(archive.kind+name[:4], archive.data)}), "0-99")
		if r.StatusCode != http.StatusBadGateway {
			t.Errorf("%s: %d", name, r.StatusCode)
		}
	}
	if files, _ := os.ReadDir(s.dir); len(files) != 0 {
		t.Errorf("%d files on the disk", len(files))
	}
}

func TestNamesOfVolumes(t *testing.T) {
	for name, want := range map[string]int{
		"film.rar": 0, "film.r00": 1, "film.r99": 100, "film.S00": 101, "film.t05": 206, "film.z99": 900,
		"film.part007.rar": 7, "film.r100": 101, "film.7z.012": 12, "x/film.mkv.001": 1,
	} {
		if archive, _, place, ok := volumeOf(name); !ok || archive[:4] != "film" || place != want {
			t.Errorf("%s: %q, %d, %v", name, archive, place, ok)
		}
	}
	// The older format has names with either stroke, the library changes them.
	data := film(50_000)
	unpack := new(Handler).rarUnpacker([]source{memory(rar4(1<<40, entry{`a\film.mkv`, data})[0])}, `a\film.mkv`, "")
	r, err := unpack(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	if got, err := io.ReadAll(r); err != nil || !bytes.Equal(got, data) {
		t.Errorf("%d bytes, %v", len(got), err)
	}
}

func TestSomebodyComesBack(t *testing.T) {
	data := bytes.Repeat(film(100_000), 5)
	shop, s := newShop(t), newStation(t, false)
	body := []string{shop.add("a", zipped(t, zip.Deflate, entry{"film.mkv", data}))}
	first := s.create("zip", body)
	s.watch(first, data)
	asked := shop.requests()
	if again := s.create("zip", body); again != first {
		t.Error("the same archive has another name")
	}
	s.watch(first, data)
	if n := shop.requests() - asked; n != 0 {
		t.Errorf("%d more requests", n)
	}
	// Somebody watches while the same name gets another archive.
	name := s.URL + "/zip/create/a-name"
	put := func(body []string) {
		text, _ := json.Marshal(body)
		r, err := http.Post(name, "application/json", bytes.NewReader(text))
		if err != nil {
			t.Fatal(err)
		}
		_ = r.Body.Close()
	}
	put(body)
	r, err := http.Get(s.URL + "/zip/stream?key=a-name")
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	other := film(200_000)
	put([]string{shop.add("b", zipped(t, zip.Deflate, entry{"film.mkv", other}))})
	if got, err := io.ReadAll(r.Body); err != nil || !bytes.Equal(got, data) {
		t.Errorf("the film ends after %d bytes: %v", len(got), err)
	}
	s.watch(s.URL+"/zip/stream?key=a-name", other)
}

// memory is a source that never fails.
type memory []byte

func (m memory) name() string { return "" }
func (m memory) open(_ context.Context, off, length int64) (io.ReadCloser, error) {
	if off < 0 || off > int64(len(m)) {
		return nil, io.EOF
	}
	return io.NopCloser(bytes.NewReader(m[off:min(off+length, int64(len(m)))])), nil
}
func (m memory) prepare(context.Context) (int64, error) { return int64(len(m)), nil }
