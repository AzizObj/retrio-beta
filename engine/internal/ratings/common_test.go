package ratings

import (
	"net/http"
	"strings"
	"testing"

	"github.com/rivulet-kodi/rivulet-engine/internal/account"
)

const (
	commonKey = "commonkey0123456789"
	score     = "/ratings/movie/tt0017925"
)

// shared is a version with a key of the app, and with or without a number at MDBList.
func shared(t *testing.T, client string) *app {
	m := newMdblist(t)
	m.common = commonKey
	a := start(t, m, t.TempDir())
	a.site.client = client
	a.common = newCommon(commonKey)
	return a
}

func (a *app) hasShared() bool {
	_, body, _ := a.send("GET", "/ratings/account")
	return strings.Contains(body, `"shared":true`)
}

func TestTheKeyOfTheAppGivesScoresWithoutAnAccount(t *testing.T) {
	for client, state := range map[string]string{"": "none", "app": "off"} {
		a := shared(t, client)
		if code, body, _ := a.send("GET", score); code != http.StatusOK || !strings.Contains(body, `"value":8.1`) {
			t.Errorf("%q: %d %s", client, code, body)
		}
		if got := a.state().State; got != state || !a.hasShared() {
			t.Errorf("%q: the state is %q", client, got)
		}
	}
}

func TestAnAccountComesBeforeTheKeyOfTheApp(t *testing.T) {
	a := shared(t, "app")
	a.send("POST", "/ratings/connect")
	a.until("on")
	a.m.with(func() { a.m.common = "" }) // Whoever sends it now is refused.
	if code, _, _ := a.send("GET", score); code != http.StatusOK || !a.common.works() {
		t.Errorf("the account was not asked: %d", code)
	}
	// MDBList ended the connection: the key of the app takes over.
	a.m.with(func() { a.m.common, a.m.access, a.m.refresh = commonKey, "", "" })
	if code, _, _ := a.send("GET", score); code != http.StatusOK {
		t.Errorf("nobody took over: %d", code)
	}
	if got := a.state().State; got != "again" {
		t.Errorf("the person does not hear of it: %q", got)
	}
}

func TestAKeyOfTheAppThatIsRefusedIsQuiet(t *testing.T) {
	a := shared(t, "")
	a.m.with(func() { a.m.common = "" })
	for range 3 {
		if code, _, _ := a.send("GET", score); code != http.StatusConflict {
			t.Errorf("a title that may have scores became %d", code)
		}
	}
	if len(a.m.asked) != 1 {
		t.Errorf("MDBList was asked %d times with a key that it refused", len(a.m.asked))
	}
	if got := a.state().State; got != "none" || a.hasShared() {
		t.Errorf("the page goes on asking: %q", got)
	}
}

func TestTheRequestsOfTheDayAreUsedUp(t *testing.T) {
	a := shared(t, "")
	a.m.with(func() { a.m.next = http.StatusTooManyRequests })
	if code, _, header := a.send("GET", score); code != http.StatusTooManyRequests || header.Get("Retry-After") != "90" {
		t.Errorf("%d, wait %q", code, header.Get("Retry-After"))
	}
	if !a.common.works() {
		t.Error("the key counts as refused")
	}
}

func TestTheKeyOfTheAppOpensNothingElse(t *testing.T) {
	a := shared(t, "")
	for _, c := range [][2]string{{"GET", "/ratings/used"}, {"POST", "/ratings/connect"}, {"POST", "/ratings/leave"}, {"GET", "/ratings/user"}, {"POST", score}} {
		if code, _, _ := a.send(c[0], c[1]); code != http.StatusNotFound {
			t.Errorf("%s %s: %d", c[0], c[1], code)
		}
	}
	for _, key := range []string{"", "short", commonKey + "&a=1", commonKey + "\n"} {
		if newCommon(key).works() {
			t.Errorf("%q counts as a key", key)
		}
	}
	a.m.Close()
	if code, body, _ := a.send("GET", score); code != http.StatusBadGateway || strings.Contains(body, commonKey) {
		t.Errorf("without internet: %d %s", code, body)
	}
	if account.IsAway(nil) {
		t.Error("nothing is away")
	}
}
