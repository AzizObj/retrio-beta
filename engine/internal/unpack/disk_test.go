package unpack

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"testing"
	"testing/iotest"
	"time"
)

func newFilms(t *testing.T, room int64) *films {
	f := &films{dir: t.TempDir(), room: func() int64 { return room }, known: map[filmKey]*unpacked{}}
	t.Cleanup(f.close)
	return f
}

// waiting is a film of which only the first half comes until more is closed.
func waiting(name string, data []byte, more <-chan struct{}) item {
	return item{name: name, size: int64(len(data)), unpack: func(ctx context.Context) (io.ReadCloser, error) {
		rest := iotest.ErrReader(io.EOF)
		return io.NopCloser(io.MultiReader(bytes.NewReader(data[:len(data)/2]), readerFunc(func([]byte) (int, error) {
			select {
			case <-more:
				return 0, io.EOF
			case <-ctx.Done():
				return 0, ctx.Err()
			}
		}), bytes.NewReader(data[len(data)/2:]), rest)), nil
	}}
}

type readerFunc func([]byte) (int, error)

func (f readerFunc) Read(p []byte) (int, error) { return f(p) }

func (f *films) files() int {
	entries, _ := os.ReadDir(f.dir)
	return len(entries)
}

func TestFilmsShareTheDisk(t *testing.T) {
	f := newFilms(t, 1500)
	one, two := film(1000), film(1001)
	never := make(chan struct{})
	first, err := f.open(t.Context(), filmKey{name: "one"}, waiting("one", one, never))
	if err != nil {
		t.Fatal(err)
	}
	if again, err := f.open(t.Context(), filmKey{name: "one"}, waiting("one", one, never)); err != nil || again != first {
		t.Errorf("two viewers of one film: %v", err)
	}
	soon(func() bool { return first.missing() == 500 })
	// 500 bytes are still to come, so there is only room for 1000 more.
	if _, err := f.open(t.Context(), filmKey{name: "two"}, waiting("two", two, never)); !errors.Is(err, errRoom) {
		t.Errorf("two films in the room of one: %v", err)
	}
	f.leave(first)
	if _, err := f.open(t.Context(), filmKey{name: "two"}, waiting("two", two, never)); !errors.Is(err, errRoom) {
		t.Errorf("somebody still watches the first one: %v", err)
	}
	f.leave(first)
	second, err := f.open(t.Context(), filmKey{name: "two"}, waiting("two", two, never))
	if err != nil {
		t.Fatalf("nobody watches the first one any more: %v", err)
	}
	if n := f.files(); n != 1 {
		t.Errorf("%d films on the disk", n)
	}
	// Leaving takes no time, whatever happens to the film.
	started := time.Now()
	f.leave(second)
	if took := time.Since(started); took > 100*time.Millisecond {
		t.Errorf("leaving took %v", took)
	}
}

func TestOnlyAFewFilmsAtOnce(t *testing.T) {
	f := newFilms(t, 1<<40)
	never := make(chan struct{})
	for i := range maxAtOnce {
		if _, err := f.open(t.Context(), filmKey{name: string(rune('a' + i))}, waiting("x", film(10), never)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := f.open(t.Context(), filmKey{name: "one more"}, waiting("x", film(10), never)); !errors.Is(err, errRoom) {
		t.Errorf("one more: %v", err)
	}
}

func TestAFilmThatFailsIsTriedAgain(t *testing.T) {
	f := newFilms(t, 1<<40)
	data := film(1000)
	broken := item{name: "x", size: 1000, unpack: func(context.Context) (io.ReadCloser, error) {
		return io.NopCloser(io.MultiReader(bytes.NewReader(data[:600]), iotest.ErrReader(errArchive))), nil
	}}
	first, err := f.open(t.Context(), filmKey{name: "x"}, broken)
	if err != nil {
		t.Fatal(err)
	}
	soon(first.failed)
	all := make(chan struct{})
	close(all)
	second, err := f.open(t.Context(), filmKey{name: "x"}, waiting("x", data, all))
	if err != nil || second == first {
		t.Fatalf("it isn't tried again: %v", err)
	}
	if got, err := io.ReadAll(second.reader(t.Context())); err != nil || !bytes.Equal(got, data) {
		t.Errorf("the second time: %d bytes, %v", len(got), err)
	}
	// Who watches the first one sees what there is of it, and only then the reason.
	if got, err := io.ReadAll(first.reader(t.Context())); !errors.Is(err, errArchive) || !bytes.Equal(got, data[:600]) {
		t.Errorf("the first time: %d bytes, %v", len(got), err)
	}
	f.leave(first)
	if !soon(func() bool { return f.files() == 1 }) {
		t.Errorf("%d files on the disk", f.files())
	}
	f.leave(second)
	f.tidy(time.Now().Add(keepTime + time.Second))
	if !soon(func() bool { return f.files() == 0 }) {
		t.Errorf("%d files are left", f.files())
	}
}

func TestClosingEndsEverything(t *testing.T) {
	f := newFilms(t, 1<<40)
	if _, err := f.open(t.Context(), filmKey{name: "x"}, waiting("x", film(1000), nil)); err != nil {
		t.Fatal(err)
	}
	f.close()
	if _, err := os.Stat(f.dir); !os.IsNotExist(err) {
		t.Errorf("the folder is still there: %v", err)
	}
	if _, err := f.open(t.Context(), filmKey{name: "y"}, waiting("y", film(10), nil)); err == nil {
		t.Error("a film is unpacked after the end")
	}
}

func TestViewerRetriesWhenOnlyTheFailedFilmFits(t *testing.T) {
	f := newFilms(t, 0)
	f.room = func() int64 {
		if f.files() == 0 {
			return 1000
		}
		return 0
	}
	key := filmKey{name: "x"}
	broken := item{name: "x", size: 1000, unpack: func(context.Context) (io.ReadCloser, error) {
		return nil, errArchive
	}}
	first, err := f.open(t.Context(), key, broken)
	if err != nil {
		t.Fatal(err)
	}
	<-first.over
	f.leave(first)
	second, err := f.open(t.Context(), key, waiting("x", film(1000), nil))
	if err != nil {
		t.Fatal(err)
	}
	f.leave(second)
}

func TestReplacingAnArchiveStopsUnpackingAfterItsViewerLeaves(t *testing.T) {
	s := newStation(t, false)
	b := s.handler.put("film", &box{}, true, true)
	item := waiting("film", film(1000), nil)
	u, err := s.handler.films.open(t.Context(), filmKey{b, item.name}, item)
	if err != nil {
		t.Fatal(err)
	}
	s.handler.put("film", &box{}, true, false)
	select {
	case <-u.over:
		t.Error("unpacking stopped while the film was still watched")
	default:
	}
	s.handler.films.leave(u)
	s.handler.leave(b)
	if !soon(func() bool { return s.handler.films.files() == 0 }) {
		t.Error("the replaced archive still has a film on disk")
	}
}

func TestClosingWaitsForAFileThatIsAlreadyBeingRemoved(t *testing.T) {
	f := newFilms(t, 1000)
	stopping, finish := make(chan struct{}), make(chan struct{})
	u, err := f.open(t.Context(), filmKey{name: "film"}, item{size: 1000, unpack: func(ctx context.Context) (io.ReadCloser, error) {
		<-ctx.Done()
		close(stopping)
		<-finish
		return nil, ctx.Err()
	}})
	if err != nil {
		t.Fatal(err)
	}
	f.leave(u)
	f.tidy(time.Now().Add(keepTime + time.Second))
	<-stopping
	done := make(chan struct{})
	go func() { f.close(); close(done) }()
	select {
	case <-done:
		t.Error("closing finished before the file could be removed")
	case <-time.After(25 * time.Millisecond):
	}
	close(finish)
	<-done
	if _, err := os.Stat(f.dir); !os.IsNotExist(err) {
		t.Errorf("the folder is still there: %v", err)
	}
}

func TestAViewerCanLeaveWhileTheDiskChecksFreeSpace(t *testing.T) {
	f := newFilms(t, 10_000)
	u, err := f.open(t.Context(), filmKey{name: "first"}, waiting("first", film(1000), nil))
	if err != nil {
		t.Fatal(err)
	}
	checking, finish := make(chan struct{}), make(chan struct{})
	f.room = func() int64 {
		close(checking)
		<-finish
		return 10_000
	}
	opened := make(chan error, 1)
	go func() {
		v, err := f.open(t.Context(), filmKey{name: "second"}, waiting("second", film(1000), nil))
		if v != nil {
			f.leave(v)
		}
		opened <- err
	}()
	<-checking
	left := make(chan struct{})
	go func() { f.leave(u); close(left) }()
	select {
	case <-left:
	case <-time.After(time.Second):
		t.Error("leaving waited for the disk")
	}
	close(finish)
	<-left
	if err := <-opened; err != nil {
		t.Error(err)
	}
}
