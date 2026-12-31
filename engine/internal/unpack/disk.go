package unpack

import (
	"context"
	"errors"
	"io"
	"math"
	"os"
	"sync"
	"time"
)

const (
	// keepTime is how long a film stays on the disk after its last viewer.
	keepTime = 5 * time.Minute
	// maxAtOnce is how many films may be on the disk.
	maxAtOnce = 6
)

var errRoom = errors.New("there isn't enough space on the disk to unpack the film")

// films are the compressed films on the disk, of all archives.
type films struct {
	dir  string
	room func() int64 // how much may be written to dir

	admit    sync.Mutex // Serializes room checks and creation of new files.
	mu       sync.Mutex
	known    map[filmKey]*unpacked // nil after the end
	retired  map[*unpacked]bool    // whether a detached film is being removed
	count    int                   // also those that are on their way out
	removing int
	removed  chan struct{} // closed each time a removal finishes
}

type filmKey struct {
	box  *box
	name string
}

// open returns a film, and begins to unpack it if nobody did yet. Whoever gets it has to leave it.
func (f *films) open(ctx context.Context, key filmKey, it item) (*unpacked, error) {
	for {
		f.mu.Lock()
		u := f.enter(key)
		f.mu.Unlock()
		if u != nil {
			return u, nil
		}
		f.admit.Lock()
		u, removed, err := f.begin(ctx, key, it)
		f.admit.Unlock()
		if removed == nil {
			return u, err
		}
		select {
		case <-removed:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
}

// enter finds a film that can still be watched. f.mu is locked.
func (f *films) enter(key filmKey) *unpacked {
	u := f.known[key]
	if u == nil || u.failed() {
		return nil
	}
	u.viewers++
	return u
}

// begin holds the admission lock and releases f.mu during disk operations.
func (f *films) begin(ctx context.Context, key filmKey, it item) (*unpacked, <-chan struct{}, error) {
	for {
		if err := ctx.Err(); err != nil {
			return nil, nil, err
		}
		f.mu.Lock()
		if f.known == nil {
			f.mu.Unlock()
			return nil, nil, errRoom
		}
		if u := f.enter(key); u != nil {
			f.mu.Unlock()
			return u, nil, nil
		}
		if f.known[key] != nil {
			f.drop(key)
		}
		// Count unwritten bytes first so that writes during the room check can only make
		// this estimate more conservative.
		count, needed := f.count, it.size
		for _, u := range f.known {
			needed += min(u.missing(), math.MaxInt64-needed)
		}
		for u := range f.retired {
			needed += min(u.missing(), math.MaxInt64-needed)
		}
		f.mu.Unlock()
		if count < maxAtOnce && needed <= f.room() {
			u, err := unpackTo(f.dir, it)
			if err != nil {
				return nil, nil, err
			}
			f.mu.Lock()
			u.viewers = 1
			f.known[key] = u
			f.count++
			f.mu.Unlock()
			return u, nil, nil
		}
		f.mu.Lock()
		if f.count < count {
			f.mu.Unlock()
			continue // A film was removed during the room check.
		}
		if f.removing == 0 {
			for key, u := range f.known {
				if u.viewers == 0 {
					f.drop(key)
				}
			}
		}
		removed := f.removed
		f.mu.Unlock()
		if removed == nil {
			return nil, nil, errRoom
		}
		return nil, removed, nil
	}
}

func (f *films) leave(u *unpacked) {
	f.mu.Lock()
	defer f.mu.Unlock()
	u.viewers--
	u.lastUsed = time.Now()
	if removing, retired := f.retired[u]; retired && !removing && u.viewers == 0 {
		f.remove(u)
	}
}

// drop takes a film out of the list. It is deleted when nobody watches it any more. f.mu is locked.
func (f *films) drop(key filmKey) {
	u := f.known[key]
	delete(f.known, key)
	if u.viewers == 0 {
		f.remove(u)
	} else {
		f.retire(u, false)
	}
}

func (f *films) retire(u *unpacked, removing bool) {
	if f.retired == nil {
		f.retired = make(map[*unpacked]bool)
	}
	f.retired[u] = removing
}

// remove begins cleanup with f.mu locked. Disk work takes place separately.
func (f *films) remove(u *unpacked) {
	f.retire(u, true)
	u.stop()
	f.removing++
	if f.removed == nil {
		f.removed = make(chan struct{})
	}
	go func() {
		u.remove()
		f.mu.Lock()
		defer f.mu.Unlock()
		delete(f.retired, u)
		f.count--
		f.removing--
		close(f.removed)
		f.removed = nil
		if f.removing > 0 {
			f.removed = make(chan struct{})
		}
	}()
}

func (f *films) dropBox(b *box) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for key := range f.known {
		if key.box == b {
			f.drop(key)
		}
	}
}

// tidy deletes the films nobody has watched for a while.
func (f *films) tidy(now time.Time) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for key, u := range f.known {
		if u.viewers == 0 && now.Sub(u.lastUsed) > keepTime {
			f.drop(key)
		}
	}
}

// close ends all unpacking. Nobody watches any more.
func (f *films) close() {
	f.admit.Lock()
	defer f.admit.Unlock()
	f.mu.Lock()
	for _, u := range f.known {
		f.remove(u)
	}
	f.known = nil
	for u, removing := range f.retired {
		if !removing {
			f.remove(u)
		}
	}
	for f.removed != nil {
		removed := f.removed
		f.mu.Unlock()
		<-removed
		f.mu.Lock()
	}
	f.mu.Unlock()
	_ = os.RemoveAll(f.dir)
}

// unpacked is a compressed film on its way to the disk. It can only be unpacked from the beginning to the
// end, so a viewer who jumps too far waits until that part is there.
type unpacked struct {
	file *os.File
	size int64
	stop context.CancelFunc
	over chan struct{}

	viewers  int // Guarded by films.mu, along with lastUsed.
	lastUsed time.Time

	mu      sync.Mutex
	written int64
	err     error
	grown   chan struct{} // closed when there is more
}

func unpackTo(dir string, it item) (*unpacked, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	file, err := os.CreateTemp(dir, "film-*")
	if err != nil {
		return nil, err
	}
	ctx, stop := context.WithCancel(context.Background())
	u := &unpacked{file: file, size: it.size, stop: stop, over: make(chan struct{}), grown: make(chan struct{})}
	go func() {
		defer close(u.over)
		_, err := safely(func() (any, error) { return nil, u.fill(ctx, it) })
		u.add(0, err)
	}()
	return u, nil
}

func (u *unpacked) fill(ctx context.Context, it item) error {
	in, err := it.unpack(ctx)
	if err != nil {
		return err
	}
	defer in.Close()
	block := make([]byte, 256<<10)
	for at := int64(0); at < u.size; {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		n, err := in.Read(block[:min(int64(len(block)), u.size-at)])
		if n > 0 {
			if _, err := u.file.WriteAt(block[:n], at); err != nil {
				return err
			}
			at += int64(n)
			u.add(n, nil)
		}
		if err != nil && at < u.size {
			if errors.Is(err, io.EOF) {
				return io.ErrUnexpectedEOF
			}
			return err
		}
	}
	return nil
}

func (u *unpacked) add(n int, err error) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.written += int64(n)
	u.err = err
	close(u.grown)
	u.grown = make(chan struct{})
}

func (u *unpacked) failed() bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.err != nil
}

// missing returns how much is still going to be written.
func (u *unpacked) missing() int64 {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.err != nil {
		return 0
	}
	return u.size - u.written
}

// remove ends the unpacking and deletes the file.
func (u *unpacked) remove() {
	<-u.over
	_ = u.file.Close()
	_ = os.Remove(u.file.Name())
}

func (u *unpacked) reader(ctx context.Context) *unpackedReader {
	return &unpackedReader{SectionReader: io.NewSectionReader(nil, 0, u.size), ctx: ctx, from: u}
}

// unpackedReader jumps like a SectionReader, and reads what is on the disk already.
type unpackedReader struct {
	*io.SectionReader
	ctx  context.Context
	from *unpacked
}

func (r *unpackedReader) Read(p []byte) (int, error) {
	at, _ := r.Seek(0, io.SeekCurrent)
	if at >= r.from.size {
		return 0, io.EOF
	}
	for {
		r.from.mu.Lock()
		written, err, grown := r.from.written, r.from.err, r.from.grown
		r.from.mu.Unlock()
		if at < written {
			n, err := r.from.file.ReadAt(p[:min(int64(len(p)), written-at)], at)
			_, _ = r.Seek(int64(n), io.SeekCurrent)
			if n > 0 {
				err = nil
			}
			return n, err
		}
		if err != nil {
			return 0, err
		}
		select {
		case <-grown:
		case <-r.ctx.Done():
			return 0, r.ctx.Err()
		}
	}
}
