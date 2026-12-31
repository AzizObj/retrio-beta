// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

// Package media implements types.MediaProber, backing the ffprobe/ffmpeg helper
// routes. All external I/O is done via os/exec (ffprobe) or the standard
// net/http client; no third-party dependencies are required.
package media

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/gateway"
	"github.com/rivulet-kodi/rivulet-engine/internal/netguard"
	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

const chunkSize = 65536 // 64 KiB — OpenSubtitles hash window

// probeTracksCacheMaxSize is the maximum number of entries kept in each of
// prober's probeCache and tracksCache.  Expired entries are swept on every
// insert; when the map still exceeds this limit after the TTL sweep, the
// soonest-expiring entry is evicted until it's back under the cap.
const probeTracksCacheMaxSize = 512

// openSubClient is a shared HTTP client for OpenSubHash (Range GETs) and
// subtitle fetches. One transport means all requests to the same host reuse a
// single TCP connection pool instead of allocating a fresh one per call. The
// dialer's Control hook re-validates the resolved IP at connect time, closing
// the DNS-rebinding gap left by the URL preflight check.
var openSubClient = &http.Client{
	Timeout: 15 * time.Second,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 10 {
			return errors.New("too many redirects")
		}
		req.Header.Del("Referer")
		return nil
	},
	Transport: gateway.Wrap(&http.Transport{
		DialContext: (&net.Dialer{
			Timeout: 10 * time.Second,
			Control: netguard.DialControl(true),
		}).DialContext,
	}, true),
}

// openSubSelfClient is the openSubClient counterpart for this server's own
// origin (selfBase). URL validation deliberately exempts that origin from
// the private-address check, but openSubClient's dialer would then refuse the
// loopback connection, so self-origin URLs go through this client instead. It
// is only ever selected by subClientFor for URLs that match selfBase, and it
// refuses to follow a redirect off that origin, so it can never be steered at
// another loopback/private target.
var openSubSelfClient = &http.Client{
	Timeout: 15 * time.Second,
	Transport: selfTransport{&http.Transport{
		DialContext: (&net.Dialer{Timeout: 10 * time.Second}).DialContext,
	}},
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 5 {
			return fmt.Errorf("stopped after %d redirects", len(via))
		}
		origin := via[0].URL
		if req.URL.Scheme != origin.Scheme || req.URL.Host != origin.Host {
			return errors.New("redirect leaves the server's own origin")
		}
		if err := validateSelfURL(req.URL.String()); err != nil {
			return fmt.Errorf("redirect: %w", err)
		}
		return nil
	},
}

// isSelfOrigin reports whether raw (after localize) is selfBase or a path
// under it. selfBase == "" never matches.
func isSelfOrigin(raw, selfBase string) bool {
	if selfBase == "" {
		return false
	}
	l := localize(raw)
	return l == selfBase || strings.HasPrefix(l, selfBase+"/")
}

// isSelfMediaPath reports whether escaped, the escaped path of a URL on this
// server's own origin, is a media route, mirroring internal/api's router
// (issue #65). Every such route is read through the media relay (relayInput),
// whether it serves local content (issue #69) or passes a remote body
// through, so a playlist behind it has its entries re-checked either way:
//
//   - local content: a torrent file (/{infoHash}/{fileIdx}[/…] and its
//     /stream/{infoHash}/{fileIdx} alias); an archive or NZB session
//     (/{zip,rar,7zip,tar,tgz,nzb}/create[/{key}], which stremio-core sends
//     as the playable URL and which redirects to /{ext}/stream/…, and
//     /{ext}/stream[/…]); a local-addon file (/local-addon/file/{id}).
//   - pass-through: /proxy/… (stremio-core's proxyHeaders form
//     /proxy/d=…&h=…/{path}, and /proxy/{stream,hls,…}), /ftp/{file} and
//     /yt/{id}.
//
// Everything else is refused, including /extractor, /base64, /hlsv2 and every
// control route.
//
// Segments are unescaped one at a time. A "." or ".." segment is refused so
// a path cannot be normalized onto another route on the way. Outside /proxy
// (whose handler splits the escaped path itself) an empty segment or an
// encoded "/" is refused too, so the router, which splits the decoded path,
// sees the same segments.
func isSelfMediaPath(escaped string) bool {
	raw := strings.Split(strings.TrimPrefix(escaped, "/"), "/")
	seg := make([]string, len(raw))
	for i, r := range raw {
		d, err := url.PathUnescape(r)
		if err != nil || d == "." || d == ".." {
			return false
		}
		seg[i] = d
	}
	if seg[0] == "proxy" {
		return len(seg) >= 2 && seg[1] != ""
	}
	for _, s := range seg {
		if s == "" || strings.Contains(s, "/") {
			return false
		}
	}
	switch {
	case isInfoHashSeg(seg[0]):
		if len(seg) < 2 {
			return false
		}
		switch seg[1] {
		case "create", "remove", "stats.json", "peers":
			return false
		}
		if len(seg) == 2 || seg[2] != "stats.json" {
			return true
		}
	case seg[0] == "stream":
		if len(seg) >= 3 && isInfoHashSeg(seg[1]) {
			return true
		}
	case seg[0] == "zip", seg[0] == "rar", seg[0] == "7zip", seg[0] == "tar", seg[0] == "tgz", seg[0] == "nzb":
		if len(seg) >= 2 && (seg[1] == "stream" || (seg[1] == "create" && len(seg) <= 3)) {
			return true
		}
	case seg[0] == "local-addon":
		if len(seg) == 3 && seg[1] == "file" {
			return true
		}
	case seg[0] == "ftp":
		if len(seg) == 2 && seg[1] != "create" && seg[1] != "stream" {
			return true
		}
	case seg[0] == "yt":
		if len(seg) == 2 {
			return true
		}
	}
	return false
}

// isSelfMediaURL is isSelfMediaPath for raw, a URL already known to be on
// this server's own origin.
func isSelfMediaURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	return isSelfMediaPath(u.EscapedPath())
}

// validateSelfURL refuses raw, a URL on this server's own origin, unless it
// may be used as a media URL (see isSelfMediaPath).
func validateSelfURL(raw string) error {
	if !isSelfMediaURL(raw) {
		return errors.New("self-origin path is not a media route")
	}
	return nil
}

// isInfoHashSeg reports whether s is a 40-hex-digit infohash, matching
// internal/api's isInfoHash.
func isInfoHashSeg(s string) bool {
	if len(s) != 40 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') && (c < 'A' || c > 'F') {
			return false
		}
	}
	return true
}

// localToken is RIVULET_LOCAL_TOKEN (HLSConfig.LocalToken), set by New. The
// clients for this server's own origin (openSubSelfClient, the relay's
// selfClient) send it, so requiring it does not lock out the media relay or the
// subtitle and hash fetches. ffmpeg never calls the server directly: it reads
// through the relay's own listener.
var localToken atomic.Pointer[string]

// selfTransport sends localToken on requests to this server's own origin.
type selfTransport struct{ http.RoundTripper }

func (t selfTransport) CloseIdleConnections() {
	if tr, ok := t.RoundTripper.(interface{ CloseIdleConnections() }); ok {
		tr.CloseIdleConnections()
	}
}

func (t selfTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if tok := localToken.Load(); tok != nil && *tok != "" {
		req = req.Clone(req.Context())
		req.Header.Set("X-Rivulet-Token", *tok)
	}
	return t.RoundTripper.RoundTrip(req)
}

// subClientFor picks the HTTP client for rawURL: the loopback-permitting
// openSubSelfClient for this server's own origin, the SSRF-guarded
// openSubClient for everything else.
func subClientFor(rawURL, selfBase string) *http.Client {
	if isSelfOrigin(rawURL, selfBase) {
		return openSubSelfClient
	}
	return openSubClient
}

// probeResultEntry holds a cached Probe() result (or error) with a wall-clock expiry.
type probeResultEntry struct {
	result    interface{}
	err       error
	expiresAt time.Time
}

// tracksCacheEntry holds a cached Tracks() result (or error) with a wall-clock expiry.
type tracksCacheEntry struct {
	result    interface{}
	err       error
	expiresAt time.Time
}

// prober is the concrete implementation of types.MediaProber.
type prober struct {
	token *string
	// baseURLLocal is the local server URL (e.g. "http://127.0.0.1:11470"),
	// used to prefix scheme-less stream URLs passed to Probe.
	baseURLLocal string
	hashBase     string // HLSConfig.HashBase
	hashFiles    func(*url.URL) bool
	hashLink     func(string) string // HLSConfig.HashLink
	hls          *hlsManager
	// privateAllow is HLSConfig.PrivateAllow: the private hosts Probe and
	// Tracks accept (see validateMediaURL).
	privateAllow *netguard.Allow
	// Probe and Tracks result caches keyed by resolved URL; short-TTL prevents
	// repeated ffprobe spawns for the same URL across consecutive player requests.
	probeMu     sync.Mutex
	probeCache  map[string]probeResultEntry
	tracksMu    sync.Mutex
	tracksCache map[string]tracksCacheEntry
	// guard bounds concurrent probes and dedupes identical in-flight ones.
	guard probeGuard
}

// New returns a MediaProber backed by system ffprobe/ffmpeg. baseURLLocal
// should include scheme and host with no trailing slash (e.g.
// "http://127.0.0.1:11470"). cfg configures the HLS transcode manager
// (issue #20; DefaultHLSConfig() reproduces the historical hardcoded
// defaults). settings is consulted for live /settings overrides at HLS
// session-creation time — see HLSConfig and effectiveSessionConfig; pass nil
// to skip /settings integration entirely.
func New(baseURLLocal string, cfg HLSConfig, settings SettingsSource) types.MediaProber {
	base := strings.TrimRight(baseURLLocal, "/")
	token := cfg.LocalToken
	localToken.Store(&token)
	p := &prober{token: &token,
		baseURLLocal: base,
		hashBase:     cfg.HashBase,
		hashFiles:    cfg.HashFiles,
		hashLink:     cfg.HashLink,
		hls:          newHLS(base, cfg, settings),
		privateAllow: cfg.PrivateAllow,
		probeCache:   make(map[string]probeResultEntry), // must be non-nil before first write
		tracksCache:  make(map[string]tracksCacheEntry), // must be non-nil before first write
	}
	// Probe/Tracks/OpenSubHash/subtitles and the HLS initial probe share one
	// concurrency budget.
	p.hls.shared = &p.guard
	// The relay is process-wide; the most recent New's list applies, which
	// is the running server's (internal/app builds one prober per Run).
	globalRelay.setPrivateAllow(cfg.PrivateAllow)
	globalRelay.setCacheBytes(cfg.RelayCacheBytes)
	return p
}

// Probe runs ffprobe on streamURL and returns the parsed JSON map.
// If streamURL has no scheme it is prefixed with p.baseURLLocal.
// A 30-second context timeout is applied to the child process.
func (p *prober) Probe(streamURL string) (interface{}, error) {
	return p.ProbeContext(context.Background(), streamURL)
}

// ProbeContext is Probe with caller cancellation. Concurrent calls for the
// same URL share one ffprobe (singleflight) and at most maxConcurrentProbes
// ffprobe/ffmpeg/HTTP probes run at once; a cancelled ctx stops this caller
// waiting without killing a probe other callers share.
func (p *prober) ProbeContext(ctx context.Context, streamURL string) (interface{}, error) {
	if !strings.Contains(streamURL, "://") {
		streamURL = p.baseURLLocal + "/" + strings.TrimLeft(streamURL, "/")
	}
	// A scheme-less path is a self-origin URL too, so it gets the same
	// self-origin path check (issue #65).
	if err := validateMediaURLContext(ctx, streamURL, p.baseURLLocal, p.privateAllow); err != nil {
		return nil, err
	}
	// Rewrite loopback HTTPS to plain HTTP (ffprobe rejects self-signed
	// certs); matches Tracks(), which applies the same rewrite before its
	// own ffprobe invocation.
	streamURL = localize(streamURL)

	// Serve from cache — avoids repeated ffprobe spawns for the same URL.
	if res, ok, err := p.cachedProbe(streamURL); ok {
		return res, err
	}

	v, err := p.guard.do(ctx, "probe|"+normalizeProbeKey(streamURL), func(runCtx context.Context) (interface{}, error) {
		if res, ok, err := p.cachedProbe(streamURL); ok {
			return res, err
		}
		return p.runProbeFFprobe(runCtx, streamURL)
	})
	return v, err
}

func (p *prober) cachedProbe(streamURL string) (interface{}, bool, error) {
	p.probeMu.Lock()
	defer p.probeMu.Unlock()
	if e, ok := p.probeCache[streamURL]; ok && time.Now().Before(e.expiresAt) {
		return e.result, true, e.err
	}
	return nil, false, nil
}

func (p *prober) runProbeFFprobe(parent context.Context, streamURL string) (interface{}, error) {
	ctx, cancel := context.WithTimeout(parent, 30*time.Second)
	defer cancel()
	if err := p.guard.acquire(ctx); err != nil {
		return nil, err
	}
	defer p.guard.release()

	// SEC-4: never hand ffprobe the real remote URL directly — it does its
	// own DNS resolution (DNS-rebinding) and would follow redirects itself.
	// Route it through the loopback relay instead; see relayInput.
	inputURL, protoWL, err := relayInput(streamURL, p.baseURLLocal)
	var out []byte
	if err == nil {
		out, err = runCapped(exec.CommandContext(ctx, "ffprobe",
			"-v", "quiet",
			"-print_format", "json",
			"-protocol_whitelist", protoWL,
			"-show_format",
			"-show_streams",
			inputURL,
		), ffprobeOutputLimit) // MED-1: bound ffprobe stdout
	}
	var result map[string]interface{}
	if err != nil {
		err = fmt.Errorf("ffprobe: %w", err)
	} else if jErr := json.Unmarshal(out, &result); jErr != nil {
		err = fmt.Errorf("ffprobe json decode: %w", jErr)
		result = nil
	}

	// Cache with TTL: 5 min on success, 30 s on error (bounds broken-URL hammering).
	p.probeMu.Lock()
	if p.probeCache == nil {
		p.probeCache = make(map[string]probeResultEntry)
	}
	if len(p.probeCache) >= probeTracksCacheMaxSize {
		now := time.Now()
		for k, v := range p.probeCache {
			if now.After(v.expiresAt) {
				delete(p.probeCache, k)
			}
		}
	}
	// Hard size cap: evict soonest-expiring entry until under limit.
	for len(p.probeCache) >= probeTracksCacheMaxSize {
		var evict string
		var evictExp time.Time
		for k, v := range p.probeCache {
			if evict == "" || v.expiresAt.Before(evictExp) {
				evict = k
				evictExp = v.expiresAt
			}
		}
		delete(p.probeCache, evict)
	}
	ttl := 5 * time.Minute
	if err != nil {
		ttl = 30 * time.Second
	}
	p.probeCache[streamURL] = probeResultEntry{result: result, err: err, expiresAt: time.Now().Add(ttl)}
	p.probeMu.Unlock()

	// Keep the historical typed-nil-map behaviour for callers.
	return result, err
}

// Tracks returns embedded non-video stream metadata for rawURL.
// It runs ffprobe -show_streams and returns a JSON-compatible slice of maps
// (one per audio or subtitle stream) in the shape:
//
//	{ "id":<stream_index>, "type":"audio"|"subtitle", "codec":<codec_name>,
//	  "lang":<tags.language>, "label":<tags.title>, "channels":<channels> }
//
// Scheme-less URLs are prefixed with p.baseURLLocal; URLs that carry their own
// scheme are validated (http/https only, non-private host) before reaching
// ffprobe, exactly as in Probe.
// The loopback HTTPS→HTTP rewrite (localize) is applied so ffprobe can read
// self-signed TLS streams.
func (p *prober) Tracks(rawURL string) (interface{}, error) {
	return p.TracksContext(context.Background(), rawURL)
}

// TracksContext is Tracks with caller cancellation, bounded concurrency and
// per-URL singleflight (see ProbeContext).
func (p *prober) TracksContext(ctx context.Context, rawURL string) (interface{}, error) {
	streamURL := rawURL
	if !strings.Contains(streamURL, "://") {
		streamURL = p.baseURLLocal + "/" + strings.TrimLeft(streamURL, "/")
	}
	// A scheme-less path is a self-origin URL too, so it gets the same
	// self-origin path check (issue #65).
	if err := validateMediaURLContext(ctx, streamURL, p.baseURLLocal, p.privateAllow); err != nil {
		return nil, err
	}
	// Rewrite loopback HTTPS to plain HTTP (ffprobe rejects self-signed certs).
	streamURL = localize(streamURL)

	// Serve from cache — avoids repeated ffprobe spawns for the same URL.
	if res, ok, err := p.cachedTracks(streamURL); ok {
		return res, err
	}
	return p.guard.do(ctx, "tracks|"+normalizeProbeKey(streamURL), func(runCtx context.Context) (interface{}, error) {
		if res, ok, err := p.cachedTracks(streamURL); ok {
			return res, err
		}
		return p.runTracksFFprobe(runCtx, streamURL)
	})
}

func (p *prober) cachedTracks(streamURL string) (interface{}, bool, error) {
	p.tracksMu.Lock()
	defer p.tracksMu.Unlock()
	if e, ok := p.tracksCache[streamURL]; ok && time.Now().Before(e.expiresAt) {
		return e.result, true, e.err
	}
	return nil, false, nil
}

func (p *prober) runTracksFFprobe(parent context.Context, streamURL string) (interface{}, error) {
	ctx, cancel := context.WithTimeout(parent, 30*time.Second)
	defer cancel()
	if err := p.guard.acquire(ctx); err != nil {
		return nil, err
	}
	defer p.guard.release()

	// SEC-4: route through the loopback relay instead of handing ffprobe the
	// real remote URL; see relayInput / Probe().
	var out []byte
	inputURL, protoWL, err := relayInput(streamURL, p.baseURLLocal)
	if err == nil {
		out, err = runCapped(exec.CommandContext(ctx, "ffprobe",
			"-v", "quiet", "-print_format", "json",
			"-protocol_whitelist", protoWL,
			"-show_streams", inputURL,
		), ffprobeOutputLimit) // MED-1: bound ffprobe stdout
	}

	var result interface{}
	if err != nil {
		err = fmt.Errorf("ffprobe: %w", err)
	} else {
		var r struct {
			Streams []struct {
				Index     int    `json:"index"`
				CodecType string `json:"codec_type"`
				CodecName string `json:"codec_name"`
				Channels  int    `json:"channels"`
				Tags      struct {
					Language string `json:"language"`
					Title    string `json:"title"`
				} `json:"tags"`
			} `json:"streams"`
		}
		if jErr := json.Unmarshal(out, &r); jErr != nil {
			err = fmt.Errorf("ffprobe json decode: %w", jErr)
		} else {
			tracks := make([]interface{}, 0, len(r.Streams))
			for _, st := range r.Streams {
				if st.CodecType == "video" {
					continue
				}
				tracks = append(tracks, map[string]interface{}{
					"id":       st.Index,
					"type":     st.CodecType,
					"codec":    st.CodecName,
					"lang":     st.Tags.Language,
					"label":    st.Tags.Title,
					"channels": st.Channels,
				})
			}
			result = tracks
		}
	}

	// Cache with TTL: 5 min on success, 30 s on error.
	p.tracksMu.Lock()
	if p.tracksCache == nil {
		p.tracksCache = make(map[string]tracksCacheEntry)
	}
	if len(p.tracksCache) >= probeTracksCacheMaxSize {
		now := time.Now()
		for k, v := range p.tracksCache {
			if now.After(v.expiresAt) {
				delete(p.tracksCache, k)
			}
		}
	}
	// Hard size cap: evict soonest-expiring entry until under limit.
	for len(p.tracksCache) >= probeTracksCacheMaxSize {
		var evict string
		var evictExp time.Time
		for k, v := range p.tracksCache {
			if evict == "" || v.expiresAt.Before(evictExp) {
				evict = k
				evictExp = v.expiresAt
			}
		}
		delete(p.tracksCache, evict)
	}
	ttl := 5 * time.Minute
	if err != nil {
		ttl = 30 * time.Second
	}
	p.tracksCache[streamURL] = tracksCacheEntry{result: result, err: err, expiresAt: time.Now().Add(ttl)}
	p.tracksMu.Unlock()

	return result, err
}

// OpenSubHash computes the OpenSubtitles 64-bit file hash for videoURL.
//
// Algorithm (per the OpenSubtitles spec):
//
//	hash = (filesize
//	        + Σ uint64LE over first 64 KiB
//	        + Σ uint64LE over last  64 KiB) mod 2^64
//
// The result is formatted as a 16-character lower-case hex string.
// Returns map[string]interface{}{"hash": <hex>, "size": <int64>}.
//
// It accepts HTTP(S) sources. The configured self-origin is optional.
func (p *prober) OpenSubHash(videoURL string) (interface{}, error) {
	return p.OpenSubHashContext(context.Background(), videoURL)
}

// OpenSubHashContext is OpenSubHash with caller cancellation, bounded
// concurrency and per-URL singleflight (see ProbeContext).
func (p *prober) OpenSubHashContext(ctx context.Context, videoURL string) (interface{}, error) {
	selfBase := p.baseURLLocal
	if p.hashFiles != nil && isSelfOrigin(videoURL, p.hashBase) {
		if file, err := url.Parse(videoURL); err == nil && p.hashFiles(file) {
			selfBase = p.hashBase
		}
	}
	if err := validateMediaURLContext(ctx, videoURL, selfBase, nil); err != nil {
		return nil, err
	}
	// Rewrite loopback HTTPS to plain HTTP: fetchHTTPChunks' openSubClient
	// is plain net/http and cannot complete a TLS handshake against this
	// server's self-signed :12470 certificate.
	if isSelfOrigin(videoURL, selfBase) {
		videoURL = localize(videoURL)
	}

	return p.guard.do(ctx, "opensub|"+normalizeProbeKey(videoURL), func(runCtx context.Context) (interface{}, error) {
		if err := p.guard.acquire(runCtx); err != nil {
			return nil, err
		}
		defer p.guard.release()
		size, head, tail, err := p.readEnds(runCtx, videoURL, selfBase)
		if err != nil {
			return nil, err
		}
		h := computeOpenSubHash(size, head, tail)
		return map[string]interface{}{
			"hash": fmt.Sprintf("%016x", h),
			"size": size,
		}, nil
	})
}

// readEnds reads the beginning and the end of a film, from this server when it has the film.
func (p *prober) readEnds(ctx context.Context, videoURL, selfBase string) (size int64, head, tail []byte, err error) {
	if p.hashLink != nil && !isSelfOrigin(videoURL, selfBase) {
		if size, head, tail, err = fetchHTTPChunks(ctx, p.hashLink(videoURL), p.hashBase); err == nil || ctx.Err() != nil {
			return size, head, tail, err
		}
	}
	return fetchHTTPChunks(ctx, videoURL, selfBase)
}

// computeOpenSubHash accumulates the uint64 checksum.
// Natural uint64 overflow implements mod 2^64.
func computeOpenSubHash(size int64, head, tail []byte) uint64 {
	var h uint64
	h += uint64(size)
	for i := 0; i+8 <= len(head); i += 8 {
		h += binary.LittleEndian.Uint64(head[i : i+8])
	}
	for i := 0; i+8 <= len(tail); i += 8 {
		h += binary.LittleEndian.Uint64(tail[i : i+8])
	}
	return h
}

// validateMediaURLContext checks the scheme and every resolved address before a fetch.
// Pass a selfBase to allow media routes on this server, or an allowlist to admit private sources.
func validateMediaURLContext(ctx context.Context, raw, selfBase string, allow *netguard.Allow) error {
	if err := checkMediaURL(ctx, raw, selfBase, allow); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return invalidMediaURLError{err}
	}
	return nil
}

// invalidMediaURLError marks a media URL the caller supplied as unusable
// (malformed, wrong scheme, refused target, unresolvable host). It keeps the
// underlying message and matches types.ErrInvalidMediaURL, which the API layer
// maps to 400 instead of 500.
type invalidMediaURLError struct{ err error }

func (e invalidMediaURLError) Error() string { return e.err.Error() }
func (e invalidMediaURLError) Unwrap() error { return e.err }
func (e invalidMediaURLError) Is(target error) bool {
	return target == types.ErrInvalidMediaURL
}

func checkMediaURL(ctx context.Context, raw, selfBase string, allow *netguard.Allow) error {
	u, err := url.Parse(raw)
	if err != nil {
		return errors.New("malformed media URL")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return fmt.Errorf("unsupported URL scheme %q (only http/https allowed)", u.Scheme)
	}
	host := u.Hostname()
	if host == "" {
		return fmt.Errorf("%s URL has no host", u.Scheme)
	}
	if isSelfOrigin(raw, selfBase) {
		return validateSelfURL(raw)
	}
	ips := []net.IP{net.ParseIP(host)}
	if ips[0] == nil {
		if ips, err = net.DefaultResolver.LookupIP(ctx, "ip", host); err != nil {
			return fmt.Errorf("%s URL host could not be resolved", u.Scheme)
		}
	}
	for _, ip := range ips {
		if err := netguard.ValidateIPAllow(ip, true, allow); err != nil {
			return fmt.Errorf("%s URL points to a blocked address", u.Scheme)
		}
	}
	return nil
}

// mediaIOError keeps transport errors from exposing request or redirect addresses.
func mediaIOError(operation string, err error) error {
	switch {
	case errors.Is(err, context.Canceled):
		return fmt.Errorf("%s: %w", operation, context.Canceled)
	case errors.Is(err, context.DeadlineExceeded):
		return fmt.Errorf("%s: %w", operation, context.DeadlineExceeded)
	case errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, io.EOF):
		return fmt.Errorf("%s: incomplete response", operation)
	}
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return fmt.Errorf("%s: could not resolve the host", operation)
	}
	var netErr *net.OpError
	if errors.As(err, &netErr) {
		return fmt.Errorf("%s: network connection failed", operation)
	}
	return fmt.Errorf("%s: upstream HTTP exchange failed", operation)
}

// fetchHTTPChunks fetches the first and last 64 KiB of a remote file, returning (size, head, tail, err).
// The first answer also tells the size of the file and where the redirects end. A link of an add-on can
// take seconds to lead to its file, and subtitles wait for this, so it is followed only once.
func fetchHTTPChunks(ctx context.Context, url, selfBase string) (size int64, head, tail []byte, err error) {
	client := subClientFor(url, selfBase)
	first, err := httpRangeGetCtx(ctx, client, url, 0, chunkSize-1)
	if err != nil {
		return 0, nil, nil, err
	}
	if first.size <= 0 {
		return 0, nil, nil, errors.New("media GET response: no size of the file")
	}

	tailStart := max(first.size-chunkSize, 0)
	last, err := httpRangeGetCtx(ctx, client, first.place, tailStart, first.size-1)
	if err != nil && first.place != url && ctx.Err() == nil {
		// Some places are good for one answer only.
		last, err = httpRangeGetCtx(ctx, client, url, tailStart, first.size-1)
	}
	if err != nil {
		return 0, nil, nil, err
	}

	return first.size, first.data, last.data, nil
}

// rangeAnswer is a part of a remote file, with what the answer tells about the file.
type rangeAnswer struct {
	data []byte
	// size is the size of the whole file, or 0 when the server does not tell it.
	size int64
	// place is where the file is, after all redirects.
	place string
}

// httpRangeGetCtx fetches the bytes [from, to] of a remote file. It gives fewer only when the file ends there.
func httpRangeGetCtx(parent context.Context, client *http.Client, url string, from, to int64) (rangeAnswer, error) {
	want := to - from + 1
	if want <= 0 {
		return rangeAnswer{}, errors.New("media GET request: invalid byte range")
	}
	ctx, cancel := context.WithTimeout(parent, 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return rangeAnswer{}, errors.New("could not create media GET request")
	}
	netguard.Tidy(req.URL)
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", from, to))

	resp, err := client.Do(req)
	if err != nil {
		return rangeAnswer{}, mediaIOError("media GET request", err)
	}
	defer func() { _ = resp.Body.Close() }()

	answer := rangeAnswer{place: resp.Request.URL.String()}
	switch resp.StatusCode {
	case http.StatusPartialContent:
		if cr := resp.Header.Get("Content-Range"); cr != "" {
			var gotFrom, gotTo int64
			if _, err := fmt.Sscanf(cr, "bytes %d-%d/", &gotFrom, &gotTo); err != nil {
				return rangeAnswer{}, errors.New("media GET response: Content-Range does not match requested range")
			}
			if _, total, ok := strings.Cut(cr, "/"); ok {
				answer.size, _ = strconv.ParseInt(total, 10, 64)
			}
			isEnd := gotTo < to && gotTo == answer.size-1
			if gotFrom != from || gotTo < from || gotTo != to && !isEnd {
				return rangeAnswer{}, errors.New("media GET response: Content-Range does not match requested range")
			}
			want = gotTo - gotFrom + 1
		}
	case http.StatusOK:
		if from != 0 {
			return rangeAnswer{}, errors.New("media GET response: server ignored Range")
		}
		if resp.ContentLength > 0 {
			answer.size = resp.ContentLength
			want = min(want, answer.size)
		}
	default:
		return rangeAnswer{}, fmt.Errorf("media GET request: unexpected status %d", resp.StatusCode)
	}

	answer.data = make([]byte, want)
	if _, err := io.ReadFull(resp.Body, answer.data); err != nil {
		return rangeAnswer{}, mediaIOError("reading media byte range", err)
	}
	return answer, nil
}
