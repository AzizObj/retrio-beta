// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package media

import (
	"context"
	"net/url"
	"strings"
	"sync"
)

// maxConcurrentProbes bounds how many ffprobe / ranged-HTTP probes (Probe,
// Tracks, OpenSubHash, SubtitlesTracks) run at once, so a burst of distinct
// URLs cannot fork-bomb the host.
const maxConcurrentProbes = 4

// probeGuard combines a concurrency semaphore with per-key singleflight. The
// zero value is ready to use.
type probeGuard struct {
	once sync.Once
	sem  chan struct{}
	mu   sync.Mutex
	runs map[string]*probeRun
}

type probeRun struct {
	done    chan struct{}
	cancel  context.CancelFunc
	waiting int
	result  any
	err     error
}

func (g *probeGuard) init() {
	g.once.Do(func() { g.sem = make(chan struct{}, maxConcurrentProbes) })
}

// acquire blocks for a probe slot or until ctx is done.
func (g *probeGuard) acquire(ctx context.Context) error {
	g.init()
	select {
	case g.sem <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (g *probeGuard) release() { <-g.sem }

// do shares a running probe until the last caller leaves.
func (g *probeGuard) do(ctx context.Context, key string, fn func(ctx context.Context) (interface{}, error)) (interface{}, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	g.mu.Lock()
	run := g.runs[key]
	if run == nil {
		runCtx, cancel := context.WithCancel(context.WithoutCancel(ctx))
		run = &probeRun{done: make(chan struct{}), cancel: cancel}
		if g.runs == nil {
			g.runs = make(map[string]*probeRun)
		}
		g.runs[key] = run
		go func() {
			defer cancel()
			run.result, run.err = fn(runCtx)
			g.mu.Lock()
			defer g.mu.Unlock()
			if g.runs[key] == run {
				delete(g.runs, key)
			}
			close(run.done)
		}()
	}
	run.waiting++
	g.mu.Unlock()

	select {
	case <-run.done:
		return run.result, run.err
	case <-ctx.Done():
		g.mu.Lock()
		if run.waiting--; run.waiting == 0 && g.runs[key] == run {
			delete(g.runs, key)
			run.cancel()
		}
		g.mu.Unlock()
		return nil, ctx.Err()
	}
}

// normalizeProbeKey canonicalizes a URL so trivially different spellings
// (scheme/host case, default port, fragment) share one in-flight probe.
func normalizeProbeKey(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return strings.TrimSpace(raw)
	}
	u.Scheme = strings.ToLower(u.Scheme)
	u.Fragment = ""
	host := strings.ToLower(u.Hostname())
	port := u.Port()
	if (u.Scheme == "http" && port == "80") || (u.Scheme == "https" && port == "443") {
		port = ""
	}
	if port != "" {
		host += ":" + port
	}
	if strings.Contains(u.Hostname(), ":") {
		host = "[" + strings.ToLower(u.Hostname()) + "]" + strings.TrimPrefix(host, strings.ToLower(u.Hostname()))
	}
	u.Host = host
	return u.String()
}
