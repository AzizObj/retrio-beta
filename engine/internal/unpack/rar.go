package unpack

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"io"
	"io/fs"
	"math"
	"path"
	"strings"
	"sync"
	"time"
	"unicode/utf16"

	"github.com/nwaples/rardecode/v2"
)

// Films in rar archives are nearly always stored as they are. Where they are in the volumes is read here,
// so that a viewer can jump. Everything else is left to the library, which can only go from the beginning
// to the end.

// rarFile is what one volume holds of a file.
type rarFile struct {
	name          string
	dir           bool
	stored        bool  // Neither compressed nor encrypted.
	before, after bool  // It began in the volume before, it goes on in the next one.
	size          int64 // Of the whole file; -1 if the archive doesn't say.
	off, packed   int64 // Where its bytes are in the volume.
}

var (
	errRar       = errors.New("the rar archive is damaged")
	errEncrypted = errors.New("the lists of the rar archive are encrypted")
)

const maxFiles = 10_000

// readRar lists the files in one volume. number is the place of the volume, or -1 if it doesn't say.
func readRar(r io.ReaderAt, size int64) (files []rarFile, number int, err error) {
	mark := make([]byte, 8)
	if _, err := r.ReadAt(mark, 0); err != nil {
		return nil, 0, err
	}
	switch {
	case bytes.HasPrefix(mark, []byte("Rar!\x1a\x07\x01\x00")):
		return readRar5(r, size)
	case bytes.HasPrefix(mark, []byte("Rar!\x1a\x07\x00")):
		files, err = readRar4(r, size)
		return files, -1, err
	}
	return nil, 0, errRar
}

func readRar4(r io.ReaderAt, size int64) ([]rarFile, error) {
	var files []rarFile
	for off := int64(7); off <= size-7; {
		start := make([]byte, 7)
		if _, err := r.ReadAt(start, off); err != nil {
			return nil, err
		}
		kind, flags, length := start[2], binary.LittleEndian.Uint16(start[3:]), int64(binary.LittleEndian.Uint16(start[5:]))
		if length < 7 || length > size-off {
			return nil, errRar
		}
		block := make([]byte, length)
		if _, err := r.ReadAt(block, off); err != nil {
			return nil, err
		}
		next := off + length
		switch {
		case kind == 0x73 && flags&0x80 != 0:
			return nil, errEncrypted
		case kind == 0x7b: // The end of the volume.
			return files, nil
		case kind == 0x74 || kind == 0x7a: // A file, or something about one.
			if length < 32 {
				return nil, errRar
			}
			packed, unpacked, name := int64(binary.LittleEndian.Uint32(block[7:])), int64(binary.LittleEndian.Uint32(block[11:])), 32
			if flags&0x100 != 0 {
				if name += 8; length < 40 {
					return nil, errRar
				}
				packed |= int64(binary.LittleEndian.Uint32(block[32:])) << 32
				unpacked |= int64(binary.LittleEndian.Uint32(block[36:])) << 32
			}
			end := name + int(binary.LittleEndian.Uint16(block[26:]))
			if end > len(block) || packed < 0 || unpacked < 0 || packed > size-next {
				return nil, errRar
			}
			if kind == 0x74 {
				files = append(files, rarFile{
					name: rarName(block[name:end], flags&0x200 != 0), dir: flags&0xe0 == 0xe0,
					stored: block[25] == 0x30 && flags&0x4 == 0,
					before: flags&0x1 != 0, after: flags&0x2 != 0, size: unpacked, off: next, packed: packed,
				})
				if flags&0x2 != 0 { // Nothing comes behind it. To look there would take a request.
					return files, nil
				}
			}
			next += packed
		case flags&0x8000 != 0:
			if length < 11 {
				return nil, errRar
			}
			packed := int64(binary.LittleEndian.Uint32(block[7:]))
			if packed > size-next {
				return nil, errRar
			}
			next += packed
		}
		if off = next; len(files) > maxFiles {
			return nil, errTooMuch
		}
	}
	return files, nil
}

// rarName reads a name of the older format: the plain letters, and behind them how the others differ.
func rarName(raw []byte, both bool) string {
	i := bytes.IndexByte(raw, 0)
	if !both || i < 0 || i+2 > len(raw) {
		return string(raw)
	}
	plain, code := raw[:i], raw[i+2:]
	high := uint16(raw[i+1]) << 8
	take := func() uint16 {
		if len(code) == 0 {
			return 0
		}
		b := code[0]
		code = code[1:]
		return uint16(b)
	}
	var name []uint16
	for len(code) > 0 {
		flags := take()
		for shift := 6; shift >= 0 && len(code) > 0; shift -= 2 {
			switch flags >> shift & 3 {
			case 0:
				name = append(name, take())
			case 1:
				name = append(name, take()|high)
			case 2:
				low := take()
				name = append(name, low|take()<<8)
			case 3:
				count, more, top := take(), uint16(0), uint16(0)
				if count&0x80 != 0 {
					count, more, top = count&0x7f, take(), high
				}
				for range count + 2 {
					if len(name) < len(plain) {
						name = append(name, (uint16(plain[len(name)])+more)&0xff|top)
					}
				}
			}
		}
	}
	return string(utf16.Decode(name))
}

func readRar5(r io.ReaderAt, size int64) (files []rarFile, number int, err error) {
	number = -1
	for off := int64(8); off <= size-7; {
		start := make([]byte, min(7, size-off))
		if _, err := r.ReadAt(start, off); err != nil {
			return nil, 0, err
		}
		length := fields{start[4:]}
		bytes := length.number()
		if bytes == 0 || bytes > 2<<20 {
			return nil, 0, errRar
		}
		off += int64(len(start) - len(length.rest))
		if bytes > uint64(size-off) {
			return nil, 0, errRar
		}
		block := make([]byte, bytes)
		if _, err := r.ReadAt(block, off); err != nil {
			return nil, 0, err
		}
		off += int64(bytes)

		head := fields{block}
		kind, flags := head.number(), head.number()
		var extra, data uint64
		if flags&1 != 0 {
			extra = head.number()
		}
		if flags&2 != 0 {
			data = head.number()
		}
		if extra > uint64(len(head.rest)) || data > uint64(size-off) {
			return nil, 0, errRar
		}
		switch kind {
		case 1: // The archive.
			if archive := head.number(); archive&1 != 0 {
				if number = 0; archive&2 != 0 {
					number = int(head.number() & 0xffff)
				}
			}
		case 2: // A file.
			about, more := head.rest[:len(head.rest)-int(extra)], fields{head.rest[len(head.rest)-int(extra):]}
			head = fields{about}
			about2, unpacked := head.number(), head.number()
			head.number() // attributes
			if about2&2 != 0 {
				head.skip(4) // time
			}
			if about2&4 != 0 {
				head.skip(4) // checksum
			}
			method := head.number() >> 7 & 7
			head.number() // system
			name := head.number()
			if name > uint64(len(head.rest)) {
				return nil, 0, errRar
			}
			f := rarFile{
				name: string(head.rest[:name]), dir: about2&1 != 0, stored: method == 0,
				before: flags&8 != 0, after: flags&0x10 != 0, size: int64(unpacked), off: off, packed: int64(data),
			}
			if about2&8 != 0 || f.size < 0 {
				f.size = -1
			}
			for len(more.rest) > 0 {
				length := more.number()
				if length == 0 || length > uint64(len(more.rest)) {
					break
				}
				record := fields{more.rest[:length]}
				more.rest = more.rest[length:]
				if record.number() == 1 {
					f.stored = false // encrypted
				}
			}
			if files = append(files, f); len(files) > maxFiles {
				return nil, 0, errTooMuch
			}
			if f.after {
				return files, number, nil
			}
		case 4:
			return nil, 0, errEncrypted
		case 5: // The end of the volume.
			return files, number, nil
		}
		off += int64(data)
	}
	return files, number, nil
}

// fields reads the numbers of the newer format: seven bits a byte, the lowest first. Past the end they are 0.
type fields struct{ rest []byte }

func (f *fields) number() uint64 {
	var n uint64
	for i, b := range f.rest {
		if i == 10 {
			break
		}
		n |= uint64(b&0x7f) << (7 * i)
		if b&0x80 == 0 {
			f.rest = f.rest[i+1:]
			return n
		}
	}
	f.rest = nil
	return 0
}

func (f *fields) skip(count int) { f.rest = f.rest[min(count, len(f.rest)):] }

// openRar finds the files in the volumes of an archive.
func (h *Handler) openRar(ctx context.Context, volumes []source, password string, limit *budget) ([]item, error) {
	lists, order, err := readVolumes(ctx, volumes, limit)
	if errors.Is(err, errEncrypted) && password != "" {
		return h.listRar(ctx, volumes, password, limit)
	}
	if err != nil {
		return nil, err
	}
	var items []item
	var rest []part // of the file that isn't at its end yet
	var packed int64
	for i, files := range lists {
		for _, f := range files {
			if f.before != (rest != nil) {
				return nil, errors.New("a volume of the rar archive is missing")
			}
			if f.packed < 0 || f.packed > math.MaxInt64-packed {
				return nil, errRar
			}
			packed += f.packed
			if rest = append(rest, part{order[i], f.off, f.packed}); f.after {
				continue
			}
			switch {
			case f.dir:
			case f.stored && f.size == packed:
				items = append(items, item{name: f.name, size: f.size, parts: rest})
			case f.size >= 0:
				items = append(items, item{name: f.name, size: f.size, unpack: h.rarUnpacker(order, f.name, password)})
			}
			rest, packed = nil, 0
		}
	}
	if rest != nil && len(items) == 0 {
		return nil, errors.New("a volume of the rar archive is missing")
	}
	return items, nil
}

// readVolumes reads the lists of all volumes, and puts the volumes in order if they say which they are.
func readVolumes(ctx context.Context, volumes []source, limit *budget) ([][]rarFile, []source, error) {
	lists, numbers := make([][]rarFile, len(volumes)), make([]int, len(volumes))
	read := func(ctx context.Context, i int) error {
		size, err := volumes[i].prepare(ctx)
		if err != nil {
			return err
		}
		lists[i], numbers[i], err = readRar(&window{ctx: ctx, src: volumes[i], size: size, budget: limit}, size)
		return err
	}
	// Reading all lists takes a request for every volume. With one film in all of them three are enough, if
	// the volumes are in order for certain, or none could say its place anyway.
	if last := len(volumes) - 1; last >= 3 {
		ends := []int{0, 1, last}
		if err := together(ctx, len(ends), func(ctx context.Context, i int) error { return read(ctx, ends[i]) }); err != nil {
			return nil, nil, err
		}
		numbered := numbers[1] >= 0
		if !numbered || numbers[0] == 0 && numbers[1] == 1 && numbers[last] == last && inRow(volumes) {
			if between := oneFile(lists[0], lists[1], lists[last], len(volumes)-2, numbered); between != nil {
				copy(lists[1:], between)
				return lists, volumes, nil
			}
		}
	}
	if err := together(ctx, len(volumes), func(ctx context.Context, i int) error {
		if lists[i] != nil {
			return nil
		}
		return read(ctx, i)
	}); err != nil {
		return nil, nil, err
	}
	placed, order := make([][]rarFile, len(volumes)), make([]source, len(volumes))
	for i, number := range numbers {
		if number < 0 || number >= len(volumes) || order[number] != nil {
			return lists, volumes, nil // They don't say it, or it makes no sense.
		}
		placed[number], order[number] = lists[i], volumes[i]
	}
	return placed, order, nil
}

// oneFile returns the lists of the volumes between the first and the last, if one file goes through all of
// them. They are like the second one then, and needn't be read: the sizes only add up if it is true. In a
// numbered volume the number takes a byte more from 128 on, and the film a byte less.
func oneFile(first, second, last []rarFile, between int, numbered bool) [][]rarFile {
	if len(first) == 0 || len(second) != 1 || len(last) == 0 {
		return nil
	}
	a, b, c := first[len(first)-1], second[0], last[0]
	if !(a.stored && b.stored && c.stored && a.after && b.before && b.after && c.before && !c.after && a.name == b.name && a.name == c.name) {
		return nil
	}
	lists, left := make([][]rarFile, between), a.size
	for i := range lists {
		f := b
		if numbered && i+1 >= 128 {
			f.off, f.packed = f.off+1, f.packed-1
		}
		if f.packed < 0 || f.packed > left {
			return nil // A stranger wrote these numbers.
		}
		lists[i] = []rarFile{f}
		left -= f.packed
	}
	if a.packed < 0 || a.packed > left || c.packed != left-a.packed {
		return nil
	}
	return lists
}

// listRar asks the library what is in an archive whose lists are encrypted.
func (h *Handler) listRar(ctx context.Context, volumes []source, password string, limit *budget) ([]item, error) {
	r, err := h.openLibrary(ctx, volumes, password, limit)
	if err != nil {
		return nil, err
	}
	defer func() { _ = r.Close() }()
	var items []item
	for {
		f, err := r.Next()
		if errors.Is(err, io.EOF) {
			return items, nil
		}
		if err != nil {
			return nil, err
		}
		if !f.IsDir && !f.UnKnownSize {
			items = append(items, item{name: f.Name, size: sizeOf(uint64(f.UnPackedSize)), unpack: h.rarUnpacker(volumes, f.Name, password)})
		}
		if len(items) > maxFiles {
			return nil, errTooMuch
		}
	}
}

func (h *Handler) rarUnpacker(volumes []source, name, password string) func(context.Context) (io.ReadCloser, error) {
	plain := func(name string) string { return path.Clean(strings.ReplaceAll(name, "\\", "/")) } // The older format has either.
	return func(ctx context.Context) (io.ReadCloser, error) {
		r, err := h.openLibrary(ctx, volumes, password, nil)
		if err != nil {
			return nil, err
		}
		for {
			f, err := r.Next()
			if err != nil {
				_ = r.Close()
				return nil, err
			}
			if plain(f.Name) == plain(name) {
				return r, nil
			}
		}
	}
}

func (h *Handler) dictionarySize() int64 {
	const largest = 256 << 20
	if h.memory > 0 {
		return min(h.memory, largest)
	}
	return largest
}

func (h *Handler) openLibrary(ctx context.Context, volumes []source, password string, limit *budget) (*rardecode.ReadCloser, error) {
	options := []rardecode.Option{rardecode.FileSystem(&volumeFiles{ctx: ctx, volumes: volumes, budget: limit}), rardecode.MaxDictionarySize(h.dictionarySize())}
	if password != "" {
		options = append(options, rardecode.Password(password))
	}
	return rardecode.OpenReader("film.part0001.rar", options...)
}

// volumeFiles shows the volumes to the library as files. The library makes up their names itself, and asks
// for a new one whenever it needs the next volume.
type volumeFiles struct {
	ctx     context.Context
	volumes []source
	budget  *budget

	mu    sync.Mutex
	names []string
}

func (v *volumeFiles) Open(name string) (fs.File, error) {
	v.mu.Lock()
	i := 0
	for i < len(v.names) && v.names[i] != name {
		i++
	}
	if i == len(v.names) && i < len(v.volumes) {
		v.names = append(v.names, name)
	}
	v.mu.Unlock()
	if i == len(v.volumes) {
		return nil, &fs.PathError{Op: "open", Path: name, Err: fs.ErrNotExist}
	}
	size, err := v.volumes[i].prepare(v.ctx)
	if err != nil {
		return nil, err
	}
	w := &window{ctx: v.ctx, src: v.volumes[i], size: size, budget: v.budget}
	return &volumeFile{io.NewSectionReader(w, 0, size), name, size}, nil
}

type volumeFile struct {
	*io.SectionReader
	title string
	bytes int64
}

func (f *volumeFile) Stat() (fs.FileInfo, error) { return f, nil }
func (f *volumeFile) Close() error               { return nil }
func (f *volumeFile) Name() string               { return f.title }
func (f *volumeFile) Size() int64                { return f.bytes }
func (f *volumeFile) Mode() fs.FileMode          { return 0o400 }
func (f *volumeFile) ModTime() time.Time         { return time.Time{} }
func (f *volumeFile) IsDir() bool                { return false }
func (f *volumeFile) Sys() any                   { return nil }
