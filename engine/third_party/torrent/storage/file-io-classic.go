package storage

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"sort"
	"sync"
	"sync/atomic"
)

// classicFile stays open as long as somebody uses it. Opening a file for every read is slow where a
// virus scanner looks at each file that is opened, as on Windows, and it looks again whenever
// something was written since.
type classicFile struct {
	*os.File
	users atomic.Int32
}

func newClassicFile(f *os.File) *classicFile {
	ret := &classicFile{File: f}
	ret.users.Store(1)
	return ret
}

// use adds a user, who has to call Close. The file must still have one.
func (me *classicFile) use() *classicFile {
	me.users.Add(1)
	return me
}

func (me *classicFile) Close() error {
	if me.users.Add(-1) != 0 {
		return nil
	}
	return me.File.Close()
}

// classicWork is what a file is open for.
type classicWork int

// On Windows a handle does one thing at a time. A viewer would wait for what arrives, and both for a flush,
// which can take seconds. So every kind of work has a handle of its own.
const (
	classicWrite classicWork = iota
	classicFlush
	classicHash
	classicRead
	classicWorks
)

func (me classicWork) flag() int {
	if me == classicWrite || me == classicFlush { // Only who may write may flush.
		return os.O_RDWR
	}
	return os.O_RDONLY
}

// Keep the four handles together. An active reader or writer keeps its
// own reference even if another file takes this one's place.
const classicFileLimit = 64

type classicHandles [classicWorks]*classicFile

func (h classicHandles) close() (err error) {
	for _, f := range h {
		if f != nil {
			err = errors.Join(err, f.Close())
		}
	}
	return
}

type classicEntry struct {
	handles classicHandles
	used    uint64
}

type classicFileIo struct {
	// Renames and shutdown wait for opens, but opens of different files don't wait for one another.
	opening   sync.RWMutex
	mu        sync.Mutex
	files     map[string]*classicEntry
	busy      map[string]chan struct{} // The files that somebody opens now. Closed when that is over.
	clock     uint64
	closed    bool
	modes     fileModes
	checkFile fileCheck
}

func (me *classicFileIo) setFileCheck(check fileCheck) { me.checkFile = check }

func newClassicFileIo() fileIo {
	return &classicFileIo{
		modes: defaultFileModes,
		files: make(map[string]*classicEntry),
		busy:  make(map[string]chan struct{}),
	}
}

func (me *classicFileIo) setModes(modes fileModes) { me.modes = modes }

func (me *classicFileIo) Close() error {
	me.mu.Lock()
	me.closed = true
	me.mu.Unlock()
	me.opening.Lock()
	defer me.opening.Unlock()
	var err error
	for name, entry := range me.files {
		delete(me.files, name)
		err = errors.Join(err, entry.handles.close())
	}
	return err
}

func (me *classicFileIo) closeWriters() (closedPaths []string, remaining int, err error) {
	me.mu.Lock()
	if me.closed {
		me.mu.Unlock()
		return nil, 0, fs.ErrClosed
	}
	var dropping []classicHandles
	for name, entry := range me.files {
		h := &entry.handles
		if h[classicWrite] != nil {
			closedPaths = append(closedPaths, name)
		}
		dropping = append(dropping, classicHandles{classicWrite: h[classicWrite], classicFlush: h[classicFlush]})
		h[classicWrite], h[classicFlush] = nil, nil
	}
	me.mu.Unlock()
	for _, handles := range dropping {
		err = errors.Join(err, handles.close())
	}
	sort.Strings(closedPaths)
	return closedPaths, 0, err
}

func (me *classicFileIo) rename(from, to string) error {
	me.opening.Lock()
	defer me.opening.Unlock()
	me.mu.Lock()
	if me.closed {
		me.mu.Unlock()
		return fs.ErrClosed
	}
	source := me.files[from]
	delete(me.files, from)
	me.mu.Unlock()
	var err error
	if source != nil {
		err = source.handles.close()
	}
	if renameErr := renameNoReplace(from, to); renameErr != nil {
		return errors.Join(err, renameErr)
	}
	me.mu.Lock()
	target := me.files[to]
	delete(me.files, to)
	me.mu.Unlock()
	if target != nil {
		err = errors.Join(err, target.handles.close())
	}
	return err
}

func (me *classicFileIo) flush(name string, offset, nbytes int64) error {
	f, err := me.open(name, classicFlush, 0)
	if err != nil {
		return err
	}
	return errors.Join(f.Sync(), f.Close())
}

func (me *classicFileIo) open(name string, work classicWork, size int64) (*classicFile, error) {
	me.opening.RLock()
	defer me.opening.RUnlock()
	// The first blocks of a film come from many peers at the same moment. If each of them opened the file, a
	// virus scanner would look at it every time, and all of them would wait for that.
	var done chan struct{}
	for {
		me.mu.Lock()
		if me.closed {
			me.mu.Unlock()
			return nil, fs.ErrClosed
		}
		if entry := me.files[name]; entry != nil && entry.handles[work] != nil {
			me.clock++
			entry.used = me.clock
			f := entry.handles[work].use()
			me.mu.Unlock()
			return f, nil
		}
		other := me.busy[name]
		if other == nil {
			done = make(chan struct{})
			me.busy[name] = done
		}
		me.mu.Unlock()
		if other == nil {
			break
		}
		<-other
	}
	defer func() {
		me.mu.Lock()
		delete(me.busy, name)
		me.mu.Unlock()
		close(done)
	}()

	opened, err := me.openHandles(name, work, size)
	if err != nil {
		return nil, err
	}
	me.mu.Lock()
	if me.closed {
		me.mu.Unlock()
		return nil, errors.Join(fs.ErrClosed, opened.close())
	}
	var evicted classicHandles
	entry := me.files[name]
	if entry == nil {
		if len(me.files) >= classicFileLimit {
			evicted = me.dropOldest()
		}
		entry = new(classicEntry)
		me.files[name] = entry
	}
	me.clock++
	entry.used = me.clock
	for i, f := range opened {
		if entry.handles[i] == nil {
			entry.handles[i], opened[i] = f, nil
		}
	}
	f := entry.handles[work].use()
	me.mu.Unlock()
	_ = opened.close() // The ones that were open already.
	_ = evicted.close()
	return f, nil
}

func (me *classicFileIo) dropOldest() classicHandles {
	var oldest string
	for name, entry := range me.files {
		if oldest == "" || entry.used < me.files[oldest].used {
			oldest = name
		}
	}
	h := me.files[oldest].handles
	delete(me.files, oldest)
	return h
}

func (me *classicFileIo) openHandles(name string, work classicWork, size int64) (h classicHandles, err error) {
	if work != classicWrite {
		f, err := os.OpenFile(name, work.flag(), 0)
		if err != nil {
			return h, err
		}
		if me.checkFile != nil {
			if err := me.checkFile(f); err != nil {
				return h, errors.Join(err, f.Close())
			}
		}
		h[work] = newClassicFile(f)
		return h, nil
	}
	writer, err := openFileExtra(name, os.O_RDWR, me.modes)
	if err != nil {
		return h, err
	}
	markSparse(writer)
	if err := me.truncateIfLarger(writer, size); err != nil {
		return h, errors.Join(err, writer.Close())
	}
	h[classicWrite] = newClassicFile(writer)
	// Opening after the first change can cost seconds in a virus scanner.
	for _, kind := range []classicWork{classicFlush, classicHash, classicRead} {
		f, err := os.OpenFile(name, kind.flag(), 0)
		if err != nil {
			return classicHandles{}, errors.Join(err, h.close())
		}
		h[kind] = newClassicFile(f)
	}
	return h, nil
}

func (me *classicFileIo) openForWrite(name string, size int64) (fileWriter, error) {
	f, err := me.open(name, classicWrite, size)
	if err != nil {
		return nil, err
	}
	return f, nil
}

func (me *classicFileIo) openForSharedRead(name string) (sharableReader, error) {
	f, err := me.open(name, classicRead, 0)
	if err != nil {
		return nil, err // Not a nil file in an interface.
	}
	return f, nil
}

func (me *classicFileIo) openForRead(name string) (fileReader, error) {
	f, err := me.open(name, classicHash, 0)
	if err != nil {
		return nil, err
	}
	return &classicFileReader{f: f}, nil
}

// classicFileReader reads a file from its own position. Others use the handle, too.
type classicFileReader struct {
	f   *classicFile
	pos int64
}

func (c *classicFileReader) Close() error {
	return c.f.Close()
}

func (c *classicFileReader) Read(p []byte) (n int, err error) {
	n, err = c.f.ReadAt(p, c.pos)
	c.pos += int64(n)
	if err == io.EOF && n > 0 {
		err = nil
	}
	return
}

func (c *classicFileReader) writeToN(w io.Writer, n int64) (written int64, err error) {
	written, err = io.Copy(w, io.NewSectionReader(c.f, c.pos, n))
	c.pos += written
	return
}

func (c *classicFileReader) seekDataOrEof(offset int64) (ret int64, err error) {
	ret, err = seekData(c.f.File, offset)
	if err == io.EOF {
		var fi os.FileInfo
		fi, err = c.f.Stat()
		if err != nil {
			return c.pos, err
		}
		ret = fi.Size()
		err = nil
	}
	if err != nil {
		return c.pos, err
	}
	c.pos = ret
	return
}

func (me *classicFileIo) truncateIfLarger(f *os.File, size int64) error {
	fi, err := f.Stat()
	if err != nil {
		return err
	}
	if me.checkFile != nil {
		if err := me.checkFile(f); err != nil {
			return err
		}
	}
	if fi.Size() <= size {
		return nil
	}
	return f.Truncate(size)
}
