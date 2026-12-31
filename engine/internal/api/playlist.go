package api

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/rivulet-kodi/rivulet-engine/internal/netguard"
	"golang.org/x/net/publicsuffix"
)

// A stream in parts is a playlist: it tells the player where its parts are. An add-on can name headers that the server
// wants to hear, so the player opens the playlist through the engine. The parts have to come the same way, or their
// server turns the player away.

const (
	playlistMark = "#EXTM3U"
	// Some servers write this before a text, and it isn't part of the text.
	byteOrderMark = "\ufeff"
	playlistType  = "application/vnd.apple.mpegurl"
	// A film of three hours has some thousand parts, a list of channels can have more.
	mostPlaylist = 16 << 20
	// The addresses get longer here. A list of very short ones could grow until the memory is full.
	mostChanged = 4 * mostPlaylist
)

var errLongPlaylist = errors.New("the playlist is too long")

var playlistAddress = regexp.MustCompile(`(?:^|[:,])URI="([^"]*)"`)

type lockKey struct{}

// WithLock tells how an address of this engine becomes one that a player can open.
func WithLock(ctx context.Context, lock func(target string) string) context.Context {
	return context.WithValue(ctx, lockKey{}, lock)
}

// lockedFor writes an address for whoever sent the request. The page needs no lock.
func lockedFor(r *http.Request, target string) string {
	if lock, ok := r.Context().Value(lockKey{}).(func(string) string); ok {
		return lock(target)
	}
	return target
}

// isWhole tells whether an answer has everything from the first byte to the last. Players ask for "bytes=0-", and many
// servers answer that with a part which is all there is.
func isWhole(resp *http.Response) bool {
	if resp.StatusCode == http.StatusOK {
		return true
	}
	var last, size int64
	_, err := fmt.Sscanf(resp.Header.Get("Content-Range"), "bytes 0-%d/%d", &last, &size)
	return resp.StatusCode == http.StatusPartialContent && err == nil && last+1 == size
}

// startOf reads the first bytes of an answer that can be a playlist. Servers give them all kinds of names and types,
// so the mark at the beginning decides.
func startOf(resp *http.Response) (start []byte, isPlaylist bool) {
	if !isWhole(resp) || resp.ContentLength > mostPlaylist {
		return nil, false
	}
	start = make([]byte, len(byteOrderMark)+len(playlistMark))
	n, _ := io.ReadFull(resp.Body, start) // An error comes again with the rest.
	start = start[:n]
	return start, strings.HasPrefix(strings.TrimPrefix(string(start), byteOrderMark), playlistMark)
}

// sendPlaylist answers with a playlist whose parts come through here too.
func sendPlaylist(w http.ResponseWriter, r *http.Request, resp *http.Response, start []byte, way proxyWay) {
	header := w.Header()
	for _, name := range []string{"Accept-Ranges", "Content-Length", "Content-Range", "ETag", "Last-Modified"} {
		header.Del(name) // They speak of the playlist as it came.
	}
	list, err := io.ReadAll(io.LimitReader(io.MultiReader(bytes.NewReader(start), resp.Body), mostPlaylist+1))
	if err == nil && len(list) > mostPlaylist {
		err = errLongPlaylist
	}
	var changed string
	if err == nil {
		changed, err = changePlaylist(string(list), resp.Request.URL, func(part *url.URL) string {
			return lockedFor(r, way.to(part))
		})
	}
	if err != nil {
		http.Error(w, errorWithoutAddress(err), http.StatusBadGateway)
		return
	}
	if !strings.Contains(strings.ToLower(header.Get("Content-Type")), "mpegurl") {
		header.Set("Content-Type", playlistType)
	}
	header.Set("Content-Length", strconv.Itoa(len(changed)))
	w.WriteHeader(http.StatusOK)
	_, _ = io.WriteString(w, changed)
}

// changePlaylist writes every address of a playlist anew. What isn't an address on the web stays as it is, such as a
// key that is in the playlist itself.
func changePlaylist(list string, base *url.URL, address func(part *url.URL) string) (string, error) {
	anew := func(reference string) string {
		part, err := url.Parse(reference)
		if err != nil {
			return reference
		}
		part = base.ResolveReference(netguard.Tidy(part))
		if part.Host == "" || part.Scheme != "http" && part.Scheme != "https" {
			return reference
		}
		return address(part)
	}
	var changed strings.Builder
	changed.Grow(2 * len(list))
	for line := range strings.Lines(strings.TrimPrefix(list, byteOrderMark)) {
		if changed.Len() > mostChanged {
			return "", errLongPlaylist
		}
		text := strings.TrimSpace(line)
		switch at := playlistAddress.FindStringSubmatchIndex(text); {
		case text == "" || text[0] == '#' && (at == nil || at[2] == at[3]):
			changed.WriteString(line)
			continue
		case text[0] == '#':
			changed.WriteString(text[:at[2]] + anew(text[at[2]:at[3]]) + text[at[3]:])
		default:
			changed.WriteString(anew(text))
		}
		changed.WriteByte('\n')
	}
	return changed.String(), nil
}

// proxyWay is how an answer came through /proxy/{options}/….
type proxyWay struct {
	options string // As they came.
	origin  *url.URL
	headers []string // "name:value"
}

// to is the address of the engine for a part of the same playlist.
func (way proxyWay) to(part *url.URL) string {
	options := way.options
	origin := part.Scheme + "://" + part.Host
	if !strings.EqualFold(origin, way.origin.Scheme+"://"+way.origin.Host) || strings.Trim(way.origin.Path, "/") != "" {
		others := url.Values{"d": {origin}}
		for _, header := range way.headers {
			if name, _, _ := strings.Cut(header, ":"); !isSecret(name) || isSameSite(way.origin, part) {
				others.Add("h", header)
			}
		}
		options = others.Encode()
	}
	target := "/proxy/" + options + "/" + strings.TrimPrefix(part.EscapedPath(), "/")
	if part.RawQuery != "" {
		target += "?" + part.RawQuery
	}
	return target
}

// isSecret knows the headers that sign somebody in.
func isSecret(name string) bool {
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "authorization", "cookie", "cookie2":
		return true
	}
	return false
}

// isSameSite tells whether two servers belong together, so that a sign-in for one of them may go to the other.
func isSameSite(from, to *url.URL) bool {
	if from.Scheme == "https" && to.Scheme != "https" {
		return false
	}
	if strings.EqualFold(from.Hostname(), to.Hostname()) {
		return true
	}
	one, err := publicsuffix.EffectiveTLDPlusOne(strings.ToLower(from.Hostname()))
	if err != nil {
		return false
	}
	other, err := publicsuffix.EffectiveTLDPlusOne(strings.ToLower(to.Hostname()))
	return err == nil && one == other
}
