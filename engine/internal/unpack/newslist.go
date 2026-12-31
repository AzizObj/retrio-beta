package unpack

import (
	"bytes"
	"cmp"
	"context"
	"encoding/xml"
	"errors"
	"io"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// An NZB file lists the files of a release, and the articles every file was cut into.

const (
	maxList     = 32 << 20
	maxArticles = 500_000 // of all files together
)

var errList = errors.New("the list of the articles is damaged")

type newsEntry struct {
	name  string
	size  int64 // about: the articles are a little bigger than what is in them
	ids   []string
	start []byte // How the file begins, if its name doesn't say what it is.
}

func readList(r io.Reader) (entries []newsEntry, password string, err error) {
	d := xml.NewDecoder(io.LimitReader(r, maxList))
	d.Strict = false
	d.CharsetReader = func(name string, in io.Reader) (io.Reader, error) {
		if name = strings.ToLower(name); name == "utf-8" || name == "utf8" {
			return in, nil
		}
		return &latin{in: in}, nil
	}
	attribute := func(e xml.StartElement, name string) string {
		for _, a := range e.Attr {
			if strings.EqualFold(a.Name.Local, name) {
				return a.Value
			}
		}
		return ""
	}
	var number, total int
	var inside, kind string
	for {
		token, err := d.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, "", errList
		}
		switch t := token.(type) {
		case xml.StartElement:
			switch inside = strings.ToLower(t.Name.Local); inside {
			case "file":
				if len(entries) == maxFiles {
					return nil, "", errTooMuch
				}
				entries = append(entries, newsEntry{name: nameIn(attribute(t, "subject"))})
			case "segment":
				if len(entries) == 0 {
					return nil, "", errList
				}
				if number, err = strconv.Atoi(attribute(t, "number")); err != nil || number < 1 || number > maxArticles {
					return nil, "", errList
				}
				size, _ := strconv.ParseInt(attribute(t, "bytes"), 10, 64)
				entries[len(entries)-1].size += min(max(size, 0), 1<<24)
			case "meta":
				kind = strings.ToLower(attribute(t, "type"))
			}
		case xml.CharData:
			text := strings.TrimSpace(string(t))
			switch {
			case text == "":
			case inside == "segment":
				e := &entries[len(entries)-1]
				if more := number - len(e.ids); more > 0 {
					if total += more; total > maxArticles {
						return nil, "", errTooMuch
					}
					e.ids = append(e.ids, make([]string, more)...)
				}
				e.ids[number-1] = strings.Trim(text, "<>")
			case inside == "meta" && kind == "password" && password == "":
				password = text
			}
		case xml.EndElement:
			inside = ""
		}
	}
	entries = slices.DeleteFunc(entries, func(e newsEntry) bool { return len(e.ids) == 0 })
	if len(entries) == 0 {
		return nil, "", errList
	}
	return entries, password, nil
}

// latin turns the older encoding of these lists into UTF-8.
type latin struct {
	in   io.Reader
	rest []byte
}

func (l *latin) Read(p []byte) (int, error) {
	if len(l.rest) == 0 {
		raw := make([]byte, 4096)
		n, err := l.in.Read(raw)
		if n == 0 {
			return 0, err
		}
		for _, b := range raw[:n] {
			l.rest = append(l.rest, string(rune(b))...)
		}
	}
	n := copy(p, l.rest)
	l.rest = l.rest[n:]
	return n, nil
}

var quoted = regexp.MustCompile(`"([^"]+)"`)

// nameIn finds the name of the file in the subject of its articles.
func nameIn(subject string) string {
	if m := quoted.FindStringSubmatch(subject); m != nil {
		return path.Base(strings.ReplaceAll(m[1], "\\", "/"))
	}
	for word := range strings.FieldsSeq(subject) {
		if word = strings.Trim(word, "[](){}<>'`,;"); isVideo(word) {
			return word
		} else if _, _, _, ok := volumeOf(word); ok {
			return word
		}
	}
	return strings.TrimSpace(subject)
}

// beside tells the files that come with a film from their names.
var beside = regexp.MustCompile(`(?i)\.(par2|nfo|sfv|srr|srs|nzb|txt|jpe?g|png|gif|srt|sub|idx|ass|md5|url|xml|exe)$`)

// release is what a list has to offer: a film, or the volumes of an archive with one.
type release struct {
	kind    string // "video", or one of the archives
	volumes []newsEntry
	places  []int
	size    int64
}

// findRelease picks the biggest film or archive.
func findRelease(ctx context.Context, news *usenet, entries []newsEntry) (release, error) {
	entries = slices.DeleteFunc(entries, func(e newsEntry) bool { return beside.MatchString(e.name) })
	if found, ok := biggest(entries); ok {
		return found, nil
	}
	// The names say nothing. The first article tells the real one, or at least how the file begins.
	if len(entries) > 1000 {
		return release{}, errTooMuch
	}
	err := together(ctx, len(entries), func(ctx context.Context, i int) error {
		e := &entries[i]
		if e.ids[0] == "" {
			return nil
		}
		a, err := news.article(ctx, e.ids[0])
		if errors.Is(err, errMissing) {
			return nil
		}
		if err != nil {
			return err
		}
		if e.start = slices.Clone(a.Data[:min(16, len(a.Data))]); a.Name != "" {
			e.name = path.Base(strings.ReplaceAll(a.Name, "\\", "/"))
		}
		return nil
	})
	if err != nil {
		return release{}, err
	}
	entries = slices.DeleteFunc(entries, func(e newsEntry) bool { return beside.MatchString(e.name) })
	if found, ok := biggest(entries); ok {
		return found, nil
	}
	return release{}, errors.New("there is no film in the list of articles")
}

func biggest(entries []newsEntry) (release, bool) {
	releases := map[string]*release{}
	for i, e := range entries {
		archive, kind, place, ok := volumeOf(e.name)
		if !ok {
			if isVideo(e.name) {
				archive, kind, ok = strconv.Itoa(i), "video", true
			} else if kind = beginning(e.start); kind == "video" {
				archive, ok = strconv.Itoa(i), true
			} else if kind != "" {
				archive, place, ok = "", i, true
			}
		}
		if !ok {
			continue
		}
		key := kind + "\x00" + archive
		r := releases[key]
		if r == nil {
			r = &release{kind: kind}
			releases[key] = r
		}
		r.volumes, r.places, r.size = append(r.volumes, e), append(r.places, place), r.size+e.size
	}
	var best *release
	for _, r := range releases {
		if best == nil || r.size > best.size || r.size == best.size && r.volumes[0].name < best.volumes[0].name {
			best = r
		}
	}
	if best == nil {
		return release{}, false
	}
	order := make([]int, len(best.volumes))
	for i := range order {
		order[i] = i
	}
	slices.SortStableFunc(order, func(a, b int) int { return cmp.Compare(best.places[a], best.places[b]) })
	sorted := make([]newsEntry, len(order))
	for i, from := range order {
		sorted[i] = best.volumes[from]
	}
	best.volumes = sorted
	return *best, true
}

// beginning tells what a file is from its first bytes.
func beginning(start []byte) string {
	switch {
	case bytes.HasPrefix(start, []byte("Rar!\x1a\x07")):
		return "rar"
	case bytes.HasPrefix(start, []byte("PK\x03\x04")):
		return "zip"
	case bytes.HasPrefix(start, []byte("7z\xbc\xaf\x27\x1c")):
		return "7zip"
	case bytes.HasPrefix(start, []byte("\x1a\x45\xdf\xa3")), len(start) >= 8 && string(start[4:8]) == "ftyp":
		return "video"
	}
	return ""
}

// sources returns the files of the release, ready to be read.
func (r release) sources(news *usenet) ([]source, error) {
	total, gone := 0, 0
	sources := make([]source, len(r.volumes))
	for i, e := range r.volumes {
		for _, id := range e.ids {
			if total++; id == "" {
				gone++
			}
		}
		sources[i] = &newsFile{news: news, title: e.name, ids: e.ids}
	}
	if gone*50 > total {
		return nil, errMissing
	}
	return sources, nil
}
