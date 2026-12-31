// Package gateway reaches the internet through the proxy that this computer is set to, as browsers do. An office can have
// no other way out, and some VPN programs set one up too.
package gateway

import (
	"context"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/netguard"
)

const (
	// How long the settings of the system are believed. A VPN can come and go while a film plays.
	believed = 10 * time.Second
	// How long it is remembered where a name leads.
	remembered = 5 * time.Minute
	mostNames  = 200
	lookTime   = 3 * time.Second
)

// settings are what the system says about its proxy.
type settings struct {
	// By the scheme of the address. The empty one is for all that have none of their own.
	servers map[string]*url.URL
	// Parts of names that are reached without it.
	except []string
}

// find tells which proxy an address takes. Nil is for none.
func (s settings) find(to *url.URL) *url.URL {
	host := strings.ToLower(to.Hostname())
	for _, pattern := range s.except {
		if pattern == "<local>" && !strings.Contains(host, ".") || matches(pattern, host) {
			return nil
		}
	}
	for _, scheme := range []string{to.Scheme, "", "socks"} {
		if server := s.servers[scheme]; server != nil {
			return server
		}
	}
	return nil
}

// matches compares a name with one of Windows, where a star stands for anything.
func matches(pattern, host string) bool {
	parts := strings.Split(pattern, "*")
	if len(parts) == 1 {
		return pattern == host
	}
	if !strings.HasPrefix(host, parts[0]) {
		return false
	}
	host = host[len(parts[0]):]
	for _, part := range parts[1 : len(parts)-1] {
		at := strings.Index(host, part)
		if at < 0 {
			return false
		}
		host = host[at+len(part):]
	}
	return strings.HasSuffix(host, parts[len(parts)-1])
}

// parse reads the two lines that Windows keeps: "server:port", or "http=server:port;https=server:port;socks=server:port".
func parse(servers, except string) settings {
	s := settings{servers: map[string]*url.URL{}}
	for _, server := range strings.FieldsFunc(servers, func(r rune) bool { return r == ';' || r == ' ' }) {
		scheme, address, isFor := strings.Cut(server, "=")
		if !isFor {
			scheme, address = "", server
		}
		scheme = strings.ToLower(scheme)
		if !strings.Contains(address, "://") {
			address = map[bool]string{true: "socks5://", false: "http://"}[scheme == "socks"] + address
		}
		if found, err := url.Parse(address); err == nil && found.Hostname() != "" {
			s.servers[scheme] = found
		}
	}
	for _, name := range strings.FieldsFunc(strings.ToLower(except), func(r rune) bool { return r == ';' || r == ',' || r == ' ' }) {
		s.except = append(s.except, strings.TrimPrefix(strings.TrimPrefix(name, "https://"), "http://"))
	}
	return s
}

// system asks for the settings again when they are old.
type system struct {
	read func() settings

	mu   sync.Mutex
	last settings
	at   time.Time
}

func (s *system) now() settings {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.at.IsZero() || time.Since(s.at) > believed {
		s.last, s.at = s.read(), time.Now()
	}
	return s.last
}

var windows = &system{read: readSystem}

type proxyKey struct{}

// transport takes the proxy for what goes through it, and the way of before for everything else.
type transport struct {
	direct, through *http.Transport
	onlyPublic      bool
	system          *system
	environment     func(*http.Request) (*url.URL, error)
	look            func(ctx context.Context, network, host string) ([]net.IP, error)

	mu    sync.Mutex
	names map[string]name
}

type name struct {
	isPrivate bool
	until     time.Time
}

// Wrap gives a transport that also knows the proxy of this computer. With onlyPublic an address of this computer or its
// network never goes through it: it goes the direct way, whose guard refuses it.
func Wrap(direct *http.Transport, onlyPublic bool) http.RoundTripper {
	return wrap(direct, onlyPublic, windows, http.ProxyFromEnvironment)
}

func wrap(direct *http.Transport, onlyPublic bool, system *system, environment func(*http.Request) (*url.URL, error)) *transport {
	through := direct.Clone()
	direct.Proxy = nil
	// It only connects to the proxy, which the person has set up themselves and which can be a program on this computer.
	through.DialContext = (&net.Dialer{Timeout: 10 * time.Second}).DialContext
	through.Proxy = func(request *http.Request) (*url.URL, error) {
		proxy, _ := request.Context().Value(proxyKey{}).(*url.URL)
		return proxy, nil
	}
	return &transport{
		direct: direct, through: through, onlyPublic: onlyPublic, system: system, environment: environment,
		look: net.DefaultResolver.LookupIP, names: map[string]name{},
	}
}

func (t *transport) RoundTrip(request *http.Request) (*http.Response, error) {
	proxy := t.find(request)
	if proxy == nil {
		return t.direct.RoundTrip(request)
	}
	return t.through.RoundTrip(request.WithContext(context.WithValue(request.Context(), proxyKey{}, proxy)))
}

func (t *transport) CloseIdleConnections() {
	t.direct.CloseIdleConnections()
	t.through.CloseIdleConnections()
}

func (t *transport) find(request *http.Request) *url.URL {
	host := request.URL.Hostname()
	// This computer is never reached through somebody else.
	if ip := net.ParseIP(host); host == "" || strings.EqualFold(host, "localhost") || ip != nil && ip.IsLoopback() {
		return nil
	}
	proxy, err := t.environment(request)
	if proxy == nil || err != nil {
		proxy = t.system.now().find(request.URL)
	}
	if proxy == nil || t.onlyPublic && t.isPrivate(request.Context(), host) {
		return nil
	}
	return proxy
}

// isPrivate tells whether a name leads into the network at home. In an office only the proxy may know the names of the
// internet, so one that is not found here is left to it.
func (t *transport) isPrivate(ctx context.Context, host string) bool {
	if ip := net.ParseIP(host); ip != nil {
		return netguard.ValidateIP(ip, true) != nil
	}
	if !strings.Contains(host, ".") {
		return true
	}
	t.mu.Lock()
	known, isKnown := t.names[host]
	t.mu.Unlock()
	if isKnown && time.Now().Before(known.until) {
		return known.isPrivate
	}
	ctx, cancel := context.WithTimeout(ctx, lookTime)
	defer cancel()
	found, err := t.look(ctx, "ip", host)
	if err != nil {
		return false
	}
	isPrivate := false
	for _, ip := range found {
		isPrivate = isPrivate || netguard.ValidateIP(ip, true) != nil
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if len(t.names) >= mostNames {
		clear(t.names)
	}
	t.names[host] = name{isPrivate, time.Now().Add(remembered)}
	return isPrivate
}
