package unpack

import (
	"archive/tar"
	"archive/zip"
	"bufio"
	"cmp"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"io"
	"math"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/bodgit/sevenzip"
)

// item is a file in an archive. A stored one has parts, a compressed one has to be unpacked.
type item struct {
	name   string
	size   int64
	parts  []part
	unpack func(ctx context.Context) (io.ReadCloser, error)
}

// listBudget is how much may be read to find out what is in an archive.
const listBudget = 64 << 20

var errArchive = errors.New("the archive is damaged")

// sizeOf reads a size as the archives write it. One that can't be is as big as can be, so it fits nowhere.
func sizeOf(size uint64) int64 { return int64(min(size, math.MaxInt64)) }

// openArchive finds the files in an archive.
func (h *Handler) openArchive(ctx context.Context, kind string, volumes []source, password string, want choice) ([]item, error) {
	limit := newBudget(listBudget + int64(len(volumes))*2*smallBlock)
	if kind == "rar" {
		return h.openRar(ctx, volumes, password, limit)
	}
	whole, err := joinSources(ctx, volumes)
	if err != nil {
		return nil, err
	}
	switch kind {
	case "zip":
		return openZip(ctx, whole, limit)
	case "7zip":
		return openSevenZip(ctx, whole, password, limit)
	case "tar":
		return openTar(ctx, whole, limit)
	case "tgz":
		return openTgz(ctx, whole, want, listBudget)
	case "parts": // A film that was only cut.
		return []item{{name: whole.name(), size: whole.size, parts: whole.parts}}, nil
	}
	return nil, errArchive
}

func openZip(ctx context.Context, whole *joined, limit *budget) ([]item, error) {
	open := func(ctx context.Context, limit *budget) (*zip.Reader, error) {
		return zip.NewReader(&window{ctx: ctx, src: whole, size: whole.size, budget: limit}, whole.size)
	}
	r, err := open(ctx, limit)
	if err != nil {
		return nil, err
	}
	var items []item
	for i, f := range r.File {
		if f.FileInfo().IsDir() {
			continue
		}
		it := item{name: f.Name, size: sizeOf(f.UncompressedSize64)}
		if f.Method == zip.Store && f.Flags&1 == 0 && f.CompressedSize64 == f.UncompressedSize64 {
			if it.size > whole.size {
				return nil, errArchive
			}
			// Where its bytes are is read when it is chosen: that takes a request for every file.
			it.parts = []part{{src: &zipFile{title: f.Name, size: it.size, index: i, whole: whole, openZip: open}, size: it.size}}
		} else {
			it.unpack = func(ctx context.Context) (io.ReadCloser, error) {
				r, err := open(ctx, nil)
				if err != nil {
					return nil, err
				}
				if i >= len(r.File) {
					return nil, errArchive
				}
				return r.File[i].Open()
			}
		}
		if items = append(items, it); len(items) > maxFiles {
			return nil, errTooMuch
		}
	}
	return items, nil
}

// zipFile is a stored file in a zip archive.
type zipFile struct {
	title   string
	size    int64
	index   int
	whole   *joined
	openZip func(context.Context, *budget) (*zip.Reader, error)
	start   shared[int64]
}

func (f *zipFile) name() string { return f.title }
func (f *zipFile) prepare(context.Context) (int64, error) {
	return f.size, nil
}

func (f *zipFile) open(ctx context.Context, off, length int64) (io.ReadCloser, error) {
	if off < 0 || length < 0 || off > f.size-length {
		return nil, io.ErrUnexpectedEOF
	}
	start, err := f.start.get(ctx, func(ctx context.Context) (int64, error) {
		r, err := f.openZip(ctx, newBudget(listBudget+int64(len(f.whole.parts))*2*smallBlock))
		if err != nil {
			return 0, err
		}
		if f.index >= len(r.File) {
			return 0, errArchive
		}
		file := r.File[f.index]
		if file.Name != f.title || file.Method != zip.Store || file.Flags&1 != 0 ||
			file.CompressedSize64 != file.UncompressedSize64 || file.UncompressedSize64 != uint64(f.size) {
			return 0, errArchive
		}
		start, err := file.DataOffset()
		if err == nil && (start < 0 || start > f.whole.size-f.size) {
			err = errArchive
		}
		return start, err
	})
	if err != nil {
		return nil, err
	}
	return f.whole.open(ctx, start+off, length)
}

func openTar(ctx context.Context, whole *joined, limit *budget) ([]item, error) {
	file := io.NewSectionReader(&window{ctx: ctx, src: whole, size: whole.size, budget: limit}, 0, whole.size)
	r := tar.NewReader(file)
	var items []item
	for {
		h, err := r.Next()
		if errors.Is(err, io.EOF) {
			return items, nil
		}
		if err != nil {
			return nil, err
		}
		off, _ := file.Seek(0, io.SeekCurrent)
		if h.Typeflag == tar.TypeReg && !sparse(h) && h.Size <= whole.size-off {
			items = append(items, item{name: h.Name, size: h.Size, parts: whole.cut(off, h.Size)})
		}
		if len(items) > maxFiles {
			return nil, errTooMuch
		}
	}
}

func sparse(h *tar.Header) bool {
	for key := range h.PAXRecords {
		if strings.HasPrefix(key, "GNU.sparse.") {
			return true
		}
	}
	return false
}

// tgz is a compressed archive that is read from the beginning on.
type tgz struct {
	*tar.Reader
	plain  *gzip.Reader
	packed *joinedReader
	grown  int64
	limit  int64 // positive while looking for a file
}

func openGzip(ctx context.Context, whole *joined, limit int64) (*tgz, error) {
	z := &tgz{packed: whole.reader(ctx), limit: limit}
	if limit > 0 {
		z.packed.end = min(z.packed.end, limit)
	}
	var err error
	if z.plain, err = gzip.NewReader(bufio.NewReaderSize(z.packed, 256<<10)); err != nil {
		_ = z.Close()
		return nil, err
	}
	z.Reader = tar.NewReader(inflated{z})
	return z, nil
}

func (z *tgz) Close() error { return z.packed.Close() }

// inflated stops a file that is made to grow without end.
type inflated struct{ *tgz }

func (i inflated) Read(p []byte) (int, error) {
	if i.limit > 0 {
		if i.grown == i.limit {
			return 0, errTooMuch
		}
		p = p[:min(int64(len(p)), i.limit-i.grown)]
	}
	n, err := i.plain.Read(p)
	i.grown += int64(n)
	if i.grown > listBudget && (i.grown-listBudget-1)/maxGrowth >= i.packed.pos {
		return 0, errArchive
	}
	if i.packed.end < i.packed.size && i.packed.pos == i.packed.end && errors.Is(err, io.ErrUnexpectedEOF) {
		return n, errTooMuch
	}
	return n, err
}

// openTgz stops at the first file that is wanted: the archive has no list, only one file after the other.
func openTgz(ctx context.Context, whole *joined, want choice, limit int64) ([]item, error) {
	r, err := openGzip(ctx, whole, limit)
	if err != nil {
		return nil, err
	}
	defer r.Close()
	var all []item
	for place := 0; ; place++ {
		h, err := r.Next()
		if errors.Is(err, io.EOF) {
			return all, nil
		}
		if err != nil {
			return nil, err
		}
		if h.Typeflag != tar.TypeReg || sparse(h) {
			continue
		}
		it := item{name: h.Name, size: h.Size, unpack: func(ctx context.Context) (io.ReadCloser, error) {
			r, err := openGzip(ctx, whole, 0)
			if err != nil {
				return nil, err
			}
			for range place + 1 {
				if _, err := r.Next(); err != nil {
					_ = r.Close()
					return nil, err
				}
			}
			return r, nil
		}}
		if all = append(all, it); len(all) > maxFiles {
			return nil, errTooMuch
		}
		if len(want.names) > 0 && want.matches(h.Name) || len(want.names) == 0 && (want.index == len(all)-1 || want.index < 0 && isVideo(h.Name)) {
			return []item{it}, nil
		}
	}
}

func openSevenZip(ctx context.Context, whole *joined, password string, limit *budget) (items []item, err error) {
	// The library stops the program over some damaged archives.
	defer func() {
		if recover() != nil {
			items, err = nil, errArchive
		}
	}()
	open := func(ctx context.Context, limit *budget) (*sevenzip.Reader, error) {
		return sevenzip.NewReaderWithPassword(&window{ctx: ctx, src: whole, size: whole.size, budget: limit}, whole.size, password)
	}
	r, err := open(ctx, limit)
	if err != nil {
		return nil, err
	}
	for i, f := range r.File {
		if f.FileInfo().IsDir() {
			continue
		}
		if items = append(items, item{name: f.Name, size: sizeOf(f.UncompressedSize), unpack: func(ctx context.Context) (io.ReadCloser, error) {
			r, err := open(ctx, nil)
			if err != nil {
				return nil, err
			}
			if i >= len(r.File) {
				return nil, errArchive
			}
			return r.File[i].Open()
		}}); len(items) > maxFiles {
			return nil, errTooMuch
		}
	}
	return items, nil
}

// choice says which file of an archive is wanted.
type choice struct {
	index int // -1 if it doesn't say
	names []*regexp.Regexp
}

// readChoice reads {"fileIdx": 1, "fileMustInclude": ["/s01e02/i"]}. Both may be left out.
func readChoice(text []byte) (choice, error) {
	c := choice{index: -1}
	if len(text) == 0 {
		return c, nil
	}
	var given struct {
		Index json.RawMessage `json:"fileIdx"`
		Names json.RawMessage `json:"fileMustInclude"`
	}
	if err := json.Unmarshal(text, &given); err != nil {
		return c, err
	}
	if n, err := strconv.Atoi(strings.Trim(string(given.Index), `"`)); err == nil && n >= 0 {
		c.index = n
	}
	var names []string
	if json.Unmarshal(given.Names, &names) != nil {
		var name string
		if json.Unmarshal(given.Names, &name) == nil && name != "" {
			names = []string{name}
		}
	}
	for _, name := range names[:min(len(names), 100)] {
		c.names = append(c.names, pattern(name))
	}
	return c, nil
}

var written = regexp.MustCompile(`^/(.*)/([a-z]*)$`)

// pattern reads a pattern as JavaScript writes it. What isn't one stands for itself. Capital letters never
// count: whoever looks for S01E02 wants s01e02 as well.
func pattern(text string) *regexp.Regexp {
	whole := text
	if m := written.FindStringSubmatch(text); m != nil {
		whole = m[1]
	}
	if p, err := regexp.Compile("(?i)" + whole); err == nil {
		return p
	}
	return regexp.MustCompile("(?i)" + regexp.QuoteMeta(text))
}

func (c choice) matches(name string) bool {
	return slices.ContainsFunc(c.names, func(p *regexp.Regexp) bool { return p.MatchString(name) })
}

// pick returns the file that is wanted: by its name, by its number, or the biggest film. If the wanted one
// isn't there, the biggest is only right when it is the only one: its name can be a made-up one. Of several
// it would be the wrong episode.
func (c choice) pick(items []item) (item, bool) {
	if matching := slices.DeleteFunc(slices.Clone(items), func(it item) bool { return !c.matches(it.name) }); len(matching) > 0 {
		return biggestFilm(matching), true
	}
	if c.index >= 0 && c.index < len(items) {
		return items[c.index], true
	}
	if len(items) == 0 {
		return item{}, false
	}
	film := biggestFilm(items)
	if c.index >= 0 || len(c.names) > 0 {
		films := 0
		for _, it := range items {
			if isVideo(it.name) && it.size > 0 && !(it.size <= film.size/4 && sampleName.MatchString(path.Base(strings.ReplaceAll(it.name, "\\", "/")))) {
				films++
			}
		}
		return film, films == 1
	}
	return film, true
}

func biggestFilm(items []item) item {
	return slices.MaxFunc(items, func(a, b item) int {
		if x, y := isVideo(a.name), isVideo(b.name); x != y {
			if x {
				return 1
			}
			return -1
		}
		return cmp.Compare(a.size, b.size)
	})
}

var videoName = regexp.MustCompile(`(?i)\.(mkv|mp4|m4v|avi|mov|ts|m2ts|mts|wmv|webm|mpg|mpeg|flv|vob|ogv|3gp)$`)
var sampleName = regexp.MustCompile(`(?i)(^|[ ._-])sample([ ._-]|$)`)

func isVideo(name string) bool { return videoName.MatchString(name) }

var volumeNames = []struct {
	pattern *regexp.Regexp
	kind    string
	first   int
}{
	{regexp.MustCompile(`(?i)^(.*)\.part(\d{1,5})\.rar$`), "rar", 0},
	{regexp.MustCompile(`(?i)^(.*)\.rar\.(\d{3,5})$`), "rar", 0},
	{regexp.MustCompile(`(?i)^(.*)\.rar()$`), "rar", 0},
	{regexp.MustCompile(`(?i)^(.*)\.r(\d{3})$`), "rar", 1},
	{regexp.MustCompile(`(?i)^(.*)\.7z(?:\.(\d{3,5}))?$`), "7zip", 0},
	{regexp.MustCompile(`(?i)^(.*)\.zip(?:\.(\d{3,5}))?$`), "zip", 0},
	{regexp.MustCompile(`(?i)^(.*)\.(?:tgz|tar\.gz)(?:\.(\d{3,5}))?$`), "tgz", 0},
	{regexp.MustCompile(`(?i)^(.*)\.tar(?:\.(\d{3,5}))?$`), "tar", 0},
	{regexp.MustCompile(`(?i)^(.*\.(?:mkv|mp4|avi|ts))\.(\d{3,5})$`), "parts", 0},
}

// lettered are the older names of the volumes: film.r00 comes after film.rar, and film.s00 after film.r99.
var lettered = regexp.MustCompile(`(?i)^(.*)\.([r-z])(\d{2})$`)

// volumeOf tells from its name which archive a file belongs to, and which place it has in it.
func volumeOf(name string) (archive, kind string, place int, ok bool) {
	name = path.Base(strings.ReplaceAll(name, "\\", "/"))
	if m := lettered.FindStringSubmatch(name); m != nil {
		place, _ = strconv.Atoi(m[3])
		return strings.ToLower(m[1]), "rar", 1 + 100*int(strings.ToLower(m[2])[0]-'r') + place, true
	}
	for _, v := range volumeNames {
		if m := v.pattern.FindStringSubmatch(name); m != nil {
			place, _ = strconv.Atoi(m[2])
			return strings.ToLower(m[1]), v.kind, v.first + place, true
		}
	}
	return "", "", 0, false
}

// inOrder sorts the volumes by their names, if all have a name that says it.
func inOrder(volumes []source) []source {
	places := make(map[source]int, len(volumes))
	for _, v := range volumes {
		_, _, place, ok := volumeOf(v.name())
		if !ok {
			return volumes
		}
		places[v] = place
	}
	sorted := slices.Clone(volumes)
	slices.SortStableFunc(sorted, func(a, b source) int { return places[a] - places[b] })
	return sorted
}

// inRow reports whether the names say that every volume is at its place, and none is missing.
func inRow(volumes []source) bool {
	first, _, begin, _ := volumeOf(volumes[0].name())
	for i, v := range volumes {
		if archive, _, place, ok := volumeOf(v.name()); !ok || archive != first || place != begin+i {
			return false
		}
	}
	return true
}
