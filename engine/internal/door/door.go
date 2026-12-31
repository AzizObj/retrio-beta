// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

// Package door runs one Noir engine at a time in the app's process.
package door

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"log/slog"
	"sync"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/noir"
)

// stopLimit is how long the app waits. Tests shorten it.
var stopLimit = 5 * time.Second

type session struct {
	cancel context.CancelFunc
	ready  chan string
	done   chan struct{}
	err    error // read only after done
}

var (
	mu      sync.Mutex
	current *session
	failure string
	output  func(string)
)

// SetLog receives cleaned warnings. The callback may run on any thread.
// With no callback the engine stays silent.
func SetLog(write func(string)) {
	mu.Lock()
	output = write
	mu.Unlock()
}

type logWriter struct{}

func (logWriter) Write(p []byte) (int, error) {
	mu.Lock()
	write := output
	mu.Unlock()
	if write != nil {
		func() { defer func() { _ = recover() }(); write(string(p)) }()
	}
	return len(p), nil
}

// Start returns the address once the listener is ready.
func Start(settings []byte) (string, error) {
	return start(settings, noir.Run)
}

type runner func(context.Context, noir.Config, func(string)) error

func start(settings []byte, run runner) (string, error) {
	mu.Lock()
	if current != nil {
		mu.Unlock()
		return "", errors.New("the engine is already running")
	}
	ctx, cancel := context.WithCancel(context.Background())
	s := &session{cancel: cancel, ready: make(chan string, 1), done: make(chan struct{})}
	current, failure = s, ""
	mu.Unlock()
	go s.serve(ctx, settings, run)
	select {
	case addr := <-s.ready:
		if ctx.Err() != nil {
			return "", errors.New("the engine stopped during start")
		}
		return addr, nil
	case <-s.done:
		return "", s.err
	}
}

func (s *session) serve(ctx context.Context, settings []byte, run runner) {
	started := false
	defer func() {
		crashed := recover() != nil
		mu.Lock()
		defer mu.Unlock()
		unexpected := crashed || ctx.Err() == nil || s.err != nil
		switch {
		case crashed:
			s.err = errors.New("the engine panicked")
		case ctx.Err() != nil && s.err == nil:
			s.err = errors.New("the engine was stopped")
		case s.err == nil:
			s.err = errors.New("the engine ended unexpectedly")
		}
		failure = "" // It may say that this end took too long.
		if started && unexpected {
			failure = s.err.Error()
		}
		s.cancel()
		current = nil
		close(s.done)
	}()
	cfg, err := noir.ParseConfig(settings)
	if err != nil {
		s.err = err
		return
	}
	defer noir.ForgetSwitches()()
	logger, writer, flags := slog.Default(), log.Writer(), log.Flags()
	defer func() {
		slog.SetDefault(logger)
		log.SetOutput(writer)
		log.SetFlags(flags)
	}()
	noir.SetupLog(logWriter{})
	if ctx.Err() != nil {
		return
	}
	err = run(ctx, cfg, func(addr string) {
		started = true
		s.ready <- addr
	})
	if err != nil {
		switch {
		case !started:
			s.err = errors.New("the engine could not start")
		case ctx.Err() != nil:
			s.err = errors.New("the engine failed to stop")
		default:
			s.err = errors.New("the engine stopped serving requests")
		}
	}
}

// Stop waits for this start only. A timed-out engine still owns its files.
func Stop() {
	mu.Lock()
	s := current
	mu.Unlock()
	if s == nil {
		return
	}
	s.cancel()
	select {
	case <-s.done:
	case <-time.After(stopLimit):
		mu.Lock()
		if current == s {
			failure = "the engine did not stop in time"
		}
		mu.Unlock()
	}
}

// Failed reports an unexpected exit until the next start.
func Failed() string {
	mu.Lock()
	defer mu.Unlock()
	return failure
}

// StartJSON is the reply to Native.start.
func StartJSON(raw []byte) string {
	address, err := Start(raw)
	if err != nil {
		msg, _ := json.Marshal(err.Error())
		return `{"error":` + string(msg) + "}"
	}
	value, _ := json.Marshal(address)
	return `{"address":` + string(value) + "}"
}
