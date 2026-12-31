package ratings

import (
	"context"
	"net/http"
	"net/url"
	"regexp"
	"sync/atomic"

	"github.com/rivulet-kodi/rivulet-engine/internal/account"
)

// builtInKey is a key of the app itself, for the few people who try a version before the launch. All of them share its requests of
// the day. It is in no file of the source: the build gives it with -ldflags "-X …/internal/ratings.builtInKey=…". MDBList wants
// no such key in an app that everybody has: there our server asks, with a plan that is made for it.
var builtInKey string

var looksLikeKey = regexp.MustCompile(`^[A-Za-z0-9]{16,64}$`)

// common is that key, until MDBList refuses it.
type common struct {
	key     string
	refused atomic.Bool
}

func newCommon(key string) *common {
	if !looksLikeKey.MatchString(key) {
		key = ""
	}
	return &common{key: key}
}

func (c *common) works() bool { return c.key != "" && !c.refused.Load() }

func (c *common) get(ctx context.Context, s *site, path string) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, s.api+path+"?"+url.Values{"apikey": {c.key}}.Encode(), nil)
	if err != nil {
		return nil, account.ErrNonsense // The error itself has the address in it, and the key with it.
	}
	data, err := account.Ask(s.http, request)
	if status := account.StatusOf(err); status == http.StatusUnauthorized || status == http.StatusForbidden {
		c.refused.Store(true)
		return nil, account.ErrAgain
	}
	return data, err
}
