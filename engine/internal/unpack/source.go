// Package unpack plays a film that is inside other files: in an archive on a server, or in the articles of
// Usenet. It reads only what it needs, while the film is being watched. Only a compressed film goes to the
// disk, and only for as long as somebody watches it.
package unpack

import (
	"context"
	"errors"
	"io"
	"math"
	"sort"
	"sync"
	"sync/atomic"
	"time"
)

// A source is a file somewhere else.
type source interface {
	name() string
	// prepare finds out how big the file is, once.
	prepare(ctx context.Context) (size int64, err error)
	// open reads length bytes from off on. The reader may end earlier.
	open(ctx context.Context, off, length int64) (io.ReadCloser, error)
}

var errTooMuch = errors.New("the lists of the archive are too long")

// budget is how much may still be read. The lists of an archive don't end if its maker doesn't want them to.
type budget struct{ left atomic.Int64 }

func newBudget(size int64) *budget {
	b := &budget{}
	b.left.Store(size)
	return b
}

// spend reports whether there was enough left. Without a budget there always is.
func (b *budget) spend(size int64) bool { return b == nil || b.left.Add(-size) >= 0 }

// blocks of a window: a read brings at least the smallest, and more the longer the reads follow each other.
const (
	smallBlock = 64 << 10
	bigBlock   = 4 << 20
)

// window lets the libraries read a source like a file.
type window struct {
	ctx    context.Context
	src    source
	size   int64
	budget *budget // nil if there is no limit

	mu    sync.Mutex
	block []byte
	off   int64
}

func (w *window) ReadAt(p []byte, off int64) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	read := 0
	for read < len(p) {
		at := off + int64(read)
		if at < 0 || at >= w.size {
			return read, io.EOF
		}
		if at < w.off || at >= w.off+int64(len(w.block)) {
			if err := w.fetch(at, len(p)-read); err != nil {
				return read, err
			}
		}
		read += copy(p[read:], w.block[at-w.off:])
	}
	return read, nil
}

func (w *window) fetch(at int64, need int) error {
	length := smallBlock
	if len(w.block) > 0 && at == w.off+int64(len(w.block)) {
		length = min(2*len(w.block), bigBlock)
	}
	length = int(min(int64(max(length, need)), w.size-at))
	if !w.budget.spend(int64(length)) {
		return errTooMuch
	}
	block, err := readPart(w.ctx, w.src, at, length)
	if err != nil {
		return err
	}
	w.block, w.off = block, at
	return nil
}

func readPart(ctx context.Context, src source, off int64, length int) ([]byte, error) {
	var err error
	for try := range tries {
		if !pause(ctx, try) {
			return nil, ctx.Err()
		}
		var body io.ReadCloser
		if body, err = src.open(ctx, off, int64(length)); err != nil {
			continue
		}
		block := make([]byte, length)
		_, err = io.ReadFull(body, block)
		_ = body.Close()
		if err == nil {
			return block, nil
		}
	}
	return nil, err
}

// tries is how often something is asked for before it counts as lost.
const tries = 4

// pause waits longer before every new try. It reports false when ctx ended.
func pause(ctx context.Context, try int) bool {
	if try == 0 {
		return ctx.Err() == nil
	}
	timer := time.NewTimer(time.Duration(try*try) * 250 * time.Millisecond)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}

// prepareAll finds out the sizes of several sources, some at the same time.
func prepareAll(ctx context.Context, sources []source) ([]int64, error) {
	sizes := make([]int64, len(sources))
	err := together(ctx, len(sources), func(ctx context.Context, i int) (err error) {
		sizes[i], err = sources[i].prepare(ctx)
		return err
	})
	return sizes, err
}

// together calls do for 0 to count-1, eight at a time, until one fails.
func together(ctx context.Context, count int, do func(ctx context.Context, i int) error) error {
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	slots := make(chan struct{}, 8)
	var wait sync.WaitGroup
	for i := range count {
		slots <- struct{}{}
		if ctx.Err() != nil {
			break
		}
		wait.Go(func() {
			defer func() { <-slots }()
			if err := do(ctx, i); err != nil {
				cancel(err)
			}
		})
	}
	wait.Wait()
	return context.Cause(ctx)
}

// part is a piece of a film, as it is in one source.
type part struct {
	src       source
	off, size int64
}

// joined is a file that was cut into several.
type joined struct {
	parts  []part
	starts []int64
	size   int64
}

func join(parts []part) *joined {
	j := &joined{parts: parts, starts: make([]int64, len(parts))}
	for i, p := range parts {
		j.starts[i] = j.size
		j.size += p.size
	}
	return j
}

func joinSources(ctx context.Context, sources []source) (*joined, error) {
	sizes, err := prepareAll(ctx, sources)
	if err != nil {
		return nil, err
	}
	if _, err := totalSize(sizes); err != nil {
		return nil, err
	}
	parts := make([]part, len(sources))
	for i, src := range sources {
		parts[i] = part{src, 0, sizes[i]}
	}
	return join(parts), nil
}

func totalSize(sizes []int64) (int64, error) {
	var total int64
	for _, size := range sizes {
		if size < 0 || size > math.MaxInt64-total {
			return 0, errArchive
		}
		total += size
	}
	return total, nil
}

func (j *joined) name() string                           { return j.parts[0].src.name() }
func (j *joined) prepare(context.Context) (int64, error) { return j.size, nil }

func (j *joined) open(ctx context.Context, off, length int64) (io.ReadCloser, error) {
	if off < 0 || length < 0 || off > j.size-length {
		return nil, io.ErrUnexpectedEOF
	}
	return &joinedReader{ctx: ctx, joined: j, pos: off, end: off + length}, nil
}

// reader reads all of it.
func (j *joined) reader(ctx context.Context) *joinedReader {
	return &joinedReader{ctx: ctx, joined: j, end: j.size}
}

// cut returns the parts that hold length bytes from off on.
func (j *joined) cut(off, length int64) []part {
	var parts []part
	for i := j.find(off); i < len(j.parts) && length > 0; i++ {
		p := j.parts[i]
		skip := off - j.starts[i]
		size := min(p.size-skip, length)
		parts = append(parts, part{p.src, p.off + skip, size})
		off, length = off+size, length-size
	}
	return parts
}

// find returns which part holds the byte at pos.
func (j *joined) find(pos int64) int {
	return sort.Search(len(j.parts), func(i int) bool { return j.starts[i]+j.parts[i].size > pos })
}

// joinedReader reads what was joined from one end to the other, and jumps.
type joinedReader struct {
	ctx context.Context
	*joined
	pos  int64
	end  int64
	body io.ReadCloser // nil after a jump
	left int64         // How much of the part comes from body.
	lost int           // How often nothing came.
}

func (f *joinedReader) Read(p []byte) (int, error) {
	for {
		if f.pos >= f.end {
			return 0, io.EOF
		}
		if f.body == nil {
			if !pause(f.ctx, f.lost) {
				return 0, f.ctx.Err()
			}
			i := f.find(f.pos)
			part, skip := f.parts[i], f.pos-f.starts[i]
			length := min(part.size-skip, f.end-f.pos)
			body, err := part.src.open(f.ctx, part.off+skip, length)
			if err != nil {
				if f.lost++; f.lost == tries {
					return 0, err
				}
				continue
			}
			f.body, f.left = body, length
		}
		n, err := f.body.Read(p[:min(int64(len(p)), f.left)])
		f.pos += int64(n)
		if f.left -= int64(n); f.left == 0 || err != nil {
			f.stop()
		}
		if n > 0 {
			f.lost = 0
			return n, nil
		}
		if err != nil {
			if f.lost++; f.lost == tries {
				if errors.Is(err, io.EOF) {
					err = io.ErrUnexpectedEOF
				}
				return 0, err
			}
		}
	}
}

func (f *joinedReader) stop() {
	if f.body != nil {
		_ = f.body.Close()
		f.body = nil
	}
}

func (f *joinedReader) Seek(offset int64, whence int) (int64, error) {
	switch whence {
	case io.SeekCurrent:
		offset += f.pos
	case io.SeekEnd:
		offset += f.size
	}
	if offset < 0 {
		return 0, errors.New("a jump to before the beginning")
	}
	if offset != f.pos {
		f.stop()
		f.pos = offset
	}
	return offset, nil
}

func (f *joinedReader) Close() error {
	f.stop()
	return nil
}
