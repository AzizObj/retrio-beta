package noir

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"net"
	"net/http"
	"net/url"
	"strings"

	"github.com/rivulet-kodi/rivulet-engine/internal/api"
	"github.com/rivulet-kodi/rivulet-engine/internal/netguard"
	"github.com/rivulet-kodi/rivulet-engine/internal/ratings"
	"github.com/rivulet-kodi/rivulet-engine/internal/saved"
	"github.com/rivulet-kodi/rivulet-engine/internal/trakt"
)

const (
	// The page has the token: the web view of the app adds it to its requests, and the page never sees it.
	tokenHeader = "X-Rivulet-Token"
	// The player and other programs have a key at the beginning of an address, /noir_key={key}/…. It opens
	// what follows and nothing else.
	keyPrefix = "/noir_key="
	keySize   = 2 * sha256.Size
)

// The parts of the engine the app uses, by the first part of the path. Everything else is closed, also
// what a later version of the engine adds. Torrents are in torrentOpen.
var openRoutes = map[string]struct{}{
	"settings": {}, "network-info": {}, "device-info": {}, "heartbeat": {}, "casting": {},
	"create": {}, "stats.json": {},
	"link": {}, "proxy": {}, "ftp": {}, "nzb": {}, "zip": {}, "rar": {}, "7zip": {}, "tar": {}, "tgz": {},
	"opensubHash": {}, "subtitles.vtt": {}, addonRoute: {}, "films": {}, "free": {}, saved.Route: {}, trakt.Route: {}, ratings.Route: {},
}

// What a player opens, besides the files of torrents.
var playerRoutes = map[string]struct{}{
	"link": {}, "proxy": {}, "ftp": {}, "nzb": {}, "zip": {}, "rar": {}, "7zip": {}, "tar": {}, "tgz": {},
	"subtitles.vtt": {},
}

// gate lets the app in and nobody else. Any website can send requests to a server on this computer, so
// it isn't enough that nobody can reach it from outside.
type gate struct {
	next   http.Handler
	token  string
	own    string // The engine reads the films it plays to find their subtitles.
	origin string
	hosts  [2]string
}

func newGate(next http.Handler, config Config, own string, address net.Addr) http.Handler {
	_, port, _ := net.SplitHostPort(address.String())
	return &gate{next, config.Token, own, config.Origin, [2]string{"127.0.0.1:" + port, "localhost:" + port}}
}

func (g *gate) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// A website can point its own name at this computer. Its requests still carry that name.
	if r.Host != g.hosts[0] && r.Host != g.hosts[1] {
		refuse(w)
		return
	}
	// A picture or a frame of a stranger inside our page can ask here too, and the web view can't tell
	// them from the page. But only the requests of the page itself carry its origin.
	origins := r.Header.Values("Origin")
	fromPage := len(origins) == 1 && origins[0] == g.origin
	if len(origins) != 0 && !fromPage {
		refuse(w)
		return
	}
	unlocked := !fromPage && g.unlock(r)
	netguard.Tidy(r.URL)
	if !routeOpen(r.URL) || fromPage && isLink(r.URL) {
		refuse(w)
		return
	}
	switch r.Method {
	case http.MethodOptions:
		// The browser asks before it sends what the page wants, and it asks without the token.
		if !fromPage {
			refuse(w)
			return
		}
		g.allowPage(w.Header())
		w.WriteHeader(http.StatusNoContent)
		return
	case http.MethodGet, http.MethodHead, http.MethodPost:
	default:
		refuse(w)
		return
	}
	if !unlocked && !g.knows(r, fromPage) {
		refuse(w)
		return
	}
	r.Header.Del(tokenHeader) // It isn't for the server behind a proxy address.
	if unlocked {
		r = r.WithContext(api.WithLock(r.Context(), g.lock))
	}
	guarded := &guardedWriter{ResponseWriter: w, sendsBack: isLink(r.URL)}
	if fromPage {
		guarded.page = g.origin
	}
	g.next.ServeHTTP(guarded, r)
	guarded.begin() // If there was nothing to write.
}

func (g *gate) allowPage(header http.Header) {
	header.Set("Access-Control-Allow-Origin", g.origin)
	header.Set("Access-Control-Allow-Methods", "GET, HEAD, POST")
	header.Set("Access-Control-Allow-Headers", "Range, Content-Type, Accept")
	header.Set("Access-Control-Allow-Private-Network", "true")
	header.Set("Access-Control-Max-Age", "600")
	header.Set("Vary", "Origin")
}

func (g *gate) knows(r *http.Request, fromPage bool) bool {
	secret := g.token
	if !fromPage {
		if secret = g.own; !playable(r.URL) {
			return false
		}
	}
	return subtle.ConstantTimeCompare([]byte(r.Header.Get(tokenHeader)), []byte(secret)) == 1
}

// unlock takes the key out of the address if it opens what follows.
func (g *gate) unlock(r *http.Request) bool {
	locked, found := strings.CutPrefix(r.RequestURI, keyPrefix)
	if !found || len(locked) < keySize || r.Method != http.MethodGet && r.Method != http.MethodHead {
		return false
	}
	key, target := locked[:keySize], locked[keySize:]
	address, err := url.ParseRequestURI(target)
	if err != nil || !playable(address) || !hmac.Equal([]byte(key), []byte(keyFor(g.token, target))) {
		return false
	}
	r.URL, r.RequestURI = address, target
	return true
}

// lock is an address without the server, with its key.
func (g *gate) lock(target string) string {
	return keyPrefix + keyFor(g.token, target) + target
}

// keyFor is the key of an address without the server: /path?query. The parts of a playlist lie beside it, so
// the key of a proxy address opens everything behind the same /proxy/{options}/.
func keyFor(token, target string) string {
	if rest, proxy := strings.CutPrefix(target, "/proxy/"); proxy {
		if end := strings.IndexByte(rest, '/'); end >= 0 {
			target = target[:len(target)-len(rest)+end+1]
		}
	}
	mac := hmac.New(sha256.New, []byte(token))
	mac.Write([]byte(target))
	return hex.EncodeToString(mac.Sum(nil))
}

func playable(address *url.URL) bool {
	parts := strings.Split(strings.Trim(address.Path, "/"), "/")
	if isTorrent(parts[0]) {
		return len(parts) == 2 && isFile(parts[1])
	}
	if parts[0] == saved.Route {
		return saved.Playable(parts[1:])
	}
	_, known := playerRoutes[parts[0]]
	return known
}

func refuse(w http.ResponseWriter) {
	http.Error(w, "forbidden", http.StatusForbidden)
}

// routeOpen looks at the path the way the engine does.
func routeOpen(address *url.URL) bool {
	parts := strings.Split(strings.Trim(address.Path, "/"), "/")
	if isTorrent(parts[0]) {
		return torrentOpen(parts[1:])
	}
	if _, open := openRoutes[parts[0]]; !open || len(parts) > 1 && parts[1] == "downloader" {
		return false
	}
	switch parts[0] {
	case "proxy":
		return proxyOpen(address)
	case addonRoute:
		return addonOpen(parts[1:])
	case saved.Route:
		return saved.Open(parts[1:])
	case "settings", "network-info", "device-info", "heartbeat", "casting", "stats.json", "opensubHash", "subtitles.vtt":
		return len(parts) == 1
	}
	return true
}

// isLink knows the films behind links. The page has no use for them, only those who play and read a film.
func isLink(address *url.URL) bool {
	first, _, _ := strings.Cut(strings.Trim(address.Path, "/"), "/")
	return first == "link"
}

func isTorrent(name string) bool {
	return len(name) == 40 && strings.Trim(name, "0123456789abcdefABCDEF") == ""
}

// torrentOpen allows /create, /stats.json, /{file} and /{file}/stats.json behind the torrent.
func torrentOpen(parts []string) bool {
	switch len(parts) {
	case 1:
		return parts[0] == "create" || parts[0] == "stats.json" || isFile(parts[0])
	case 2:
		return isFile(parts[0]) && parts[1] == "stats.json"
	}
	return false
}

// isFile knows the number of a file, or -1 for the biggest one.
func isFile(name string) bool {
	return name == "-1" || name != "" && len(name) < 7 && strings.Trim(name, "0123456789") == ""
}

// proxyOpen allows /proxy/d={address}&h={header}…/{path}, which the page uses for links that need
// headers. The engine has many more proxies behind the same name.
func proxyOpen(address *url.URL) bool {
	parts := strings.SplitN(strings.Trim(address.EscapedPath(), "/"), "/", 3)
	if len(parts) < 2 || parts[0] != "proxy" {
		return false
	}
	options, err := url.ParseQuery(parts[1])
	if err != nil {
		return false
	}
	target, err := url.Parse(options.Get("d"))
	return err == nil && target.Host != "" && (target.Scheme == "http" || target.Scheme == "https")
}

// What an answer may say about itself. A link of an add-on can name headers to answer with, and some of
// them would lead the page somewhere else or leave something behind in it. Who may read the answer is
// decided here alone.
var answerHeaders = map[string]struct{}{
	"Accept-Ranges": {}, "Content-Disposition": {}, "Content-Length": {}, "Content-Range": {}, "Content-Type": {},
	"Etag": {}, "Last-Modified": {}, "Retry-After": {},
}

// guardedWriter marks every answer as what it is. A film comes from strangers, so the browser must not
// take it for a page, whatever they say it is.
type guardedWriter struct {
	http.ResponseWriter
	page  string // the origin of the page that asked, if it was one
	begun bool
	// The player tries a link itself when the engine can't read it, and this answer tells it to.
	sendsBack bool
}

func (w *guardedWriter) begin() {
	if w.begun {
		return
	}
	w.begun = true
	header := w.Header()
	for name := range header {
		if _, known := answerHeaders[name]; !known && !(name == "Location" && w.sendsBack) {
			delete(header, name)
		}
	}
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	header.Set("Referrer-Policy", "no-referrer")
	header.Set("Cache-Control", "no-store")
	header.Set("Vary", "Origin")
	if w.page != "" {
		header.Set("Access-Control-Allow-Origin", w.page)
		header.Set("Access-Control-Expose-Headers", "Accept-Ranges, Content-Length, Content-Range, Content-Type, Retry-After")
	}
}

func (w *guardedWriter) WriteHeader(status int) {
	w.begin()
	w.ResponseWriter.WriteHeader(status)
}

func (w *guardedWriter) Write(data []byte) (int, error) {
	w.begin()
	return w.ResponseWriter.Write(data)
}

// Unwrap is for http.ResponseController.
func (w *guardedWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}
