package unpack

import (
	"context"
	"sync"
)

// shared is something slow that several may want at the same time. It is done once. When nobody waits for
// it any more, it is told to stop. What came out is kept, a failure isn't.
type shared[T any] struct {
	mu      sync.Mutex
	run     *run[T]
	discard func(T) // Releases a result that can't be kept.
}

type run[T any] struct {
	done    chan struct{}
	stop    context.CancelFunc
	waiting int
	given   bool // Everybody left before it was done.
	value   T
	err     error
}

func (s *shared[T]) get(ctx context.Context, do func(context.Context) (T, error)) (T, error) {
	for {
		r := s.join(do)
		var value T
		err := ctx.Err()
		select {
		case <-r.done:
			value, err = r.value, r.err
		case <-ctx.Done():
			err = ctx.Err()
		}
		s.mu.Lock()
		again := err != nil && r.given && ctx.Err() == nil // It was stopped just before this one came.
		if r.waiting--; r.waiting == 0 && !r.over() {
			r.given = true
			r.stop()
		}
		s.mu.Unlock()
		if !again {
			return value, err
		}
	}
}

func (r *run[T]) over() bool {
	select {
	case <-r.done:
		return true
	default:
		return false
	}
}

func (s *shared[T]) join(do func(context.Context) (T, error)) *run[T] {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.run == nil {
		// What comes out may go on reading with this context: it ends with forget, not when do returns.
		ctx, stop := context.WithCancel(context.Background())
		r := &run[T]{done: make(chan struct{}), stop: stop}
		s.run = r
		go func() {
			value, err := safely(func() (T, error) { return do(ctx) })
			s.mu.Lock()
			discard := err == nil && (r.given || s.run != r)
			if discard { // It was told to stop in the last moment, and can't go on reading.
				err = context.Canceled
			} else {
				r.value = value
			}
			r.err = err
			if err != nil {
				stop()
				if s.run == r {
					s.run = nil
				}
			}
			close(r.done)
			s.mu.Unlock()
			if discard && s.discard != nil {
				s.discard(value)
			}
		}()
	}
	s.run.waiting++
	return s.run
}

// forget lets go of what came out.
func (s *shared[T]) forget() {
	s.mu.Lock()
	r := s.run
	s.run = nil
	if r != nil {
		r.stop()
	}
	discard := r != nil && r.over() && r.err == nil
	s.mu.Unlock()
	if discard && s.discard != nil {
		s.discard(r.value)
	}
}

// safely keeps the program alive when a library stops over a damaged archive.
func safely[T any](do func() (T, error)) (value T, err error) {
	defer func() {
		if recover() != nil {
			err = errArchive
		}
	}()
	return do()
}
