package netguard

import (
	"errors"
	"net/http"
	"net/url"
)

// CheckRedirect is for clients that open links of strangers. The address that leads somewhere else can hold
// the key of an account, so the next server only hears a referer that was asked for and can be sent safely.
func CheckRedirect(r *http.Request, via []*http.Request) error {
	if len(via) >= 10 {
		return errors.New("too many redirects")
	}
	previous := via[len(via)-1]
	if r.Response != nil {
		// Go has put the path of the next address together anew already.
		if next, err := url.Parse(r.Response.Header.Get("Location")); err == nil {
			r.URL = previous.URL.ResolveReference(Tidy(next))
		}
	}
	if previous.Header.Get("Referer") == "" || previous.URL.Scheme == "https" && r.URL.Scheme == "http" {
		r.Header.Del("Referer")
	}
	return nil
}
