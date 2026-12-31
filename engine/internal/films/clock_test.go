package films

import (
	"crypto/tls"
	"crypto/x509"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"
)

func TestAWrongClockIsNotAnInternetThatIsDown(t *testing.T) {
	server := httptest.NewTLSServer(http.NotFoundHandler())
	defer server.Close()
	until := server.Certificate().NotAfter
	// A connection of the time before would not look at the certificate again.
	server.Client().Transport.(*http.Transport).DisableKeepAlives = true
	ask := func(now time.Time) error {
		client := server.Client()
		client.Transport.(*http.Transport).TLSClientConfig = &tls.Config{
			RootCAs: client.Transport.(*http.Transport).TLSClientConfig.RootCAs, Time: func() time.Time { return now },
		}
		response, err := client.Get(server.URL)
		if err == nil {
			_ = response.Body.Close()
		}
		return err
	}
	for _, test := range []struct {
		name string
		now  time.Time
		want bool
	}{
		{"right", time.Now(), false},
		{"years ahead", until.AddDate(3, 0, 0), true},
		{"years behind", server.Certificate().NotBefore.AddDate(-1, 0, 0), true},
		{"a site that forgot its certificate", until.AddDate(0, 0, 3), false},
	} {
		if err := ask(test.now); isClockWrong(err, test.now) != test.want {
			t.Errorf("%s: %v", test.name, err)
		}
	}
	if isClockWrong(errors.New("no such host"), time.Now()) || isClockWrong(x509.UnknownAuthorityError{}, time.Now()) {
		t.Error("another trouble looks like the clock")
	}
}

func TestAClockThatJumpsLeavesTheAnswers(t *testing.T) {
	s := store{t.TempDir()}
	put := func(name string, age time.Duration) {
		s.save(name, name)
		at := time.Now().Add(-age)
		if err := os.Chtimes(s.path(name), at, at); err != nil {
			t.Fatal(err)
		}
	}
	has := func(name string) bool {
		_, err := os.Stat(s.path(name))
		return err == nil
	}
	year := 365 * 24 * time.Hour

	// All of them seem old when the clock is a year ahead.
	put("one", year)
	put("two", year+time.Hour)
	s.tidy()
	if !has("one") || !has("two") {
		t.Error("nothing is left without the internet")
	}
	// Once there is a new one, the old ones go.
	put("new", 0)
	s.tidy()
	if has("one") || has("two") || !has("new") {
		t.Error("the old answers stay for ever")
	}
	// One from the future is not a new one, and still better than nothing.
	put("later", -year)
	var got string
	if age, ok := s.load("later", &got); !ok || age != oldest || got != "later" {
		t.Errorf("from the future: %s %v %q", age, ok, got)
	}
}
