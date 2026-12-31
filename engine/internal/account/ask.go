package account

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/gateway"
)

const (
	maxAnswer = 8 << 20
	patience  = 20 * time.Second
	// A site says how long to wait. Without that, or with something odd, this long.
	usualWait, longestWait = time.Minute, time.Hour
)

var (
	// ErrRefused is a Refusal of the token that was sent along.
	ErrRefused = errors.New("the token is refused")
	// ErrDead is a Refusal of the token for new tokens.
	ErrDead = errors.New("the connection is over")
)

// Refusal is an answer of a site that isn't what was asked for.
type Refusal struct {
	Status int
	Wait   time.Duration
	Reason string // A word for programs, like "invalid_grant".
}

func (r *Refusal) Error() string { return "the site answered " + strconv.Itoa(r.Status) }

func (r *Refusal) Is(target error) bool {
	return target == ErrRefused && r.Status == http.StatusUnauthorized || target == ErrDead && r.Reason == "invalid_grant"
}

// StatusOf is 0 if nobody answered.
func StatusOf(err error) int {
	var r *Refusal
	if errors.As(err, &r) {
		return r.Status
	}
	return 0
}

// IsAway tells that it is the internet or the site, and not what was asked.
func IsAway(err error) bool {
	status := StatusOf(err)
	return err != nil && (status == 0 || status >= 500)
}

func NewClient() *http.Client {
	return &http.Client{
		Timeout:   patience,
		Transport: gateway.Wrap(http.DefaultTransport.(*http.Transport).Clone(), false),
		// What is sent along is only for the site itself.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

// Ask gives the answer of a site, or a Refusal. No error tells an address, and nothing here goes into a log: it would tell
// what somebody watches.
func Ask(client *http.Client, request *http.Request) ([]byte, error) {
	request.Header.Set("User-Agent", "Retrio")
	response, err := client.Do(request)
	if err != nil {
		return nil, errors.New("the site doesn't answer")
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, maxAnswer))
	if response.StatusCode < 200 || response.StatusCode > 299 {
		var said struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(data, &said)
		return nil, &Refusal{response.StatusCode, waitOf(response.Header), said.Error}
	}
	if err != nil {
		return nil, errors.New("the site stopped in the middle")
	}
	return data, nil
}

func waitOf(header http.Header) time.Duration {
	seconds, err := strconv.ParseInt(header.Get("Retry-After"), 10, 64)
	if err != nil || seconds < 1 {
		return usualWait
	}
	return Seconds(seconds, longestWait)
}

// Seconds is a time that a site gives. A number that is too large for a clock would come out as one in the past.
func Seconds(n int64, longest time.Duration) time.Duration {
	return time.Duration(min(max(n, 0), int64(longest/time.Second))) * time.Second
}

// IsPageOf tells if an address is a page of a domain that nobody else can answer for.
func IsPageOf(address, domain string) bool {
	page, err := url.Parse(address)
	return err == nil && page.Scheme == "https" && page.User == nil && (page.Host == domain || strings.HasSuffix(page.Host, "."+domain))
}

// Sleep is the usual one for a Config.
func Sleep(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
		return true
	case <-ctx.Done():
		return false
	}
}
