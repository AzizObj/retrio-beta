package gateway

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/rivulet-kodi/rivulet-engine/internal/netguard"
)

func TestTheLinesOfWindowsAreRead(t *testing.T) {
	one := parse("127.0.0.1:7890", "localhost;127.*;192.168.*;*.office.example;<local>")
	each := parse("http=one.example:80;https=two.example:81;socks=three.example:1080", "")
	for _, test := range []struct {
		settings settings
		address  string
		want     string
	}{
		{one, "https://api.example/film", "http://127.0.0.1:7890"},
		{one, "http://api.example/film", "http://127.0.0.1:7890"},
		{one, "http://192.168.1.4/film", ""},
		{one, "https://wiki.office.example/", ""},
		{one, "https://office.example/", "http://127.0.0.1:7890"},
		{one, "http://nas/film", ""},
		{each, "http://api.example/", "http://one.example:80"},
		{each, "https://api.example/", "http://two.example:81"},
		{parse("socks=three.example:1080", ""), "https://api.example/", "socks5://three.example:1080"},
		{parse("socks5://127.0.0.1:1080", ""), "https://api.example/", "socks5://127.0.0.1:1080"},
		{parse("", ""), "https://api.example/", ""},
		{parse("::nothing::", ""), "https://api.example/", ""},
		{settings{}, "https://api.example/", ""},
	} {
		to, _ := url.Parse(test.address)
		got := ""
		if proxy := test.settings.find(to); proxy != nil {
			got = proxy.String()
		}
		if got != test.want {
			t.Errorf("%s: got %q, want %q", test.address, got, test.want)
		}
	}
}

func TestOnlyWhatIsOutsideGoesThroughTheProxy(t *testing.T) {
	var asked []string
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.URL.String())
		_, _ = io.WriteString(w, "from the proxy")
	}))
	defer proxy.Close()
	here := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "from here") }))
	defer here.Close()

	set := &system{read: func() settings { return parse(strings.TrimPrefix(proxy.URL, "http://"), "") }}
	nobody := func(*http.Request) (*url.URL, error) { return nil, nil }
	guarded := func() *http.Transport {
		return &http.Transport{DialContext: (&net.Dialer{Control: netguard.DialControl(true)}).DialContext}
	}
	way := wrap(guarded(), true, set, nobody)
	defer way.CloseIdleConnections()
	way.look = func(_ context.Context, _, host string) ([]net.IP, error) {
		switch host {
		case "inside.example":
			return []net.IP{net.ParseIP("93.184.216.34"), net.ParseIP("192.168.1.1")}, nil
		case "unknown.example":
			return nil, errors.New("no such host")
		}
		return []net.IP{net.ParseIP("93.184.216.34")}, nil
	}
	ask := func(address string) string {
		response, err := (&http.Client{Transport: way}).Get(address)
		if err != nil {
			return "refused"
		}
		defer func() { _ = response.Body.Close() }()
		text, _ := io.ReadAll(response.Body)
		return string(text)
	}
	for address, want := range map[string]string{
		"http://film.example/a.mkv":    "from the proxy",
		"http://unknown.example/a.mkv": "from the proxy", // Only the proxy of an office knows it.
		"http://192.168.1.1/":          "refused",
		"http://169.254.169.254/":      "refused",
		"http://router/":               "refused",
		"http://inside.example/":       "refused",
		here.URL:                       "refused", // The guard of the direct way.
		proxy.URL:                      "refused", // The proxy itself is not a place to go.
	} {
		if got := ask(address); got != want {
			t.Errorf("%s: got %q, want %q", address, got, want)
		}
	}
	if len(asked) != 2 {
		t.Errorf("the proxy was asked for %v", asked)
	}

	open := wrap(&http.Transport{}, false, set, nobody)
	defer open.CloseIdleConnections()
	if response, err := (&http.Client{Transport: open}).Get(here.URL); err != nil {
		t.Error(err)
	} else {
		text, _ := io.ReadAll(response.Body)
		_ = response.Body.Close()
		if string(text) != "from here" {
			t.Errorf("this computer: got %q", text)
		}
	}
}

func TestTheEnvironmentComesFirst(t *testing.T) {
	set := &system{read: func() settings { return parse("windows.example:1", "") }}
	own, _ := url.Parse("http://own.example:2")
	way := wrap(&http.Transport{}, false, set, func(*http.Request) (*url.URL, error) { return own, nil })
	request, _ := http.NewRequest(http.MethodGet, "https://api.example/", nil)
	if got := way.find(request); got != own {
		t.Errorf("got %v", got)
	}
}
