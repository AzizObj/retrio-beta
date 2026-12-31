package ratings

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/account"
)

// site asks MDBList. It has one kind of permission for apps, and that one opens the whole account.
type site struct {
	client string // The number of the app, which is no secret.
	api    string
	http   *http.Client
}

// signIn sends a form, and the addresses end with a slash: MDBList takes nothing else here.
func (s *site) signIn(ctx context.Context, what string, form url.Values, answer any) error {
	form.Set("client_id", s.client)
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, s.api+"/oauth/"+what+"/", strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	data, err := account.Ask(s.http, request)
	if err != nil || answer == nil {
		return err
	}
	if json.Unmarshal(data, answer) != nil {
		return account.ErrNonsense
	}
	return nil
}

func (s *site) get(ctx context.Context, path, token string) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, s.api+path, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Authorization", "Bearer "+token)
	return account.Ask(s.http, request)
}

func (s *site) Code(ctx context.Context) (account.Code, error) {
	var answer struct {
		Device   string `json:"device_code"`
		Code     string `json:"user_code"`
		URL      string `json:"verification_uri"`
		Whole    string `json:"verification_uri_complete"` // Has the code in it, so the person only has to say yes.
		Expires  int64  `json:"expires_in"`
		Interval int64  `json:"interval"`
	}
	err := s.signIn(ctx, "device-authorization", url.Values{"scope": {"write"}}, &answer)
	page := answer.Whole
	if !s.HasPage(page) {
		page = answer.URL
	}
	return account.Code{
		Device: answer.Device, Shown: answer.Code, URL: page,
		Life: account.Seconds(answer.Expires, time.Hour), Every: account.Seconds(answer.Interval, time.Minute),
	}, err
}

func (s *site) Tokens(ctx context.Context, device string) (account.Tokens, error) {
	var got account.Tokens
	err := s.signIn(ctx, "token", url.Values{"grant_type": {"urn:ietf:params:oauth:grant-type:device_code"}, "device_code": {device}}, &got)
	var no *account.Refusal
	switch {
	case account.IsAway(err):
		return got, account.ErrNotYet
	case errors.As(err, &no) && no.Reason == "authorization_pending":
		return got, account.ErrNotYet
	case errors.As(err, &no) && (no.Reason == "slow_down" || no.Status == http.StatusTooManyRequests):
		return got, account.ErrSlower
	}
	return got, err
}

func (s *site) Renew(ctx context.Context, refresh string) (account.Tokens, error) {
	var got account.Tokens
	err := s.signIn(ctx, "token", url.Values{"grant_type": {"refresh_token"}, "refresh_token": {refresh}}, &got)
	return got, err
}

func (s *site) Revoke(ctx context.Context, access string) error {
	return s.signIn(ctx, "revoke_token", url.Values{"token": {access}}, nil)
}

// user is all that the app needs to know about the account. The rest of the answer stays here.
type user struct {
	Name  string `json:"username"`
	Used  int    `json:"api_requests_count"`
	Limit int    `json:"api_requests"`
}

func (s *site) user(ctx context.Context, access string) (user, error) {
	data, err := s.get(ctx, "/user", access)
	if err != nil {
		return user{}, err
	}
	var who user
	if json.Unmarshal(data, &who) != nil {
		return user{}, account.ErrNonsense
	}
	return who, nil
}

// Who is only for the settings to show: nothing here belongs to one account and not to another.
func (s *site) Who(ctx context.Context, access string) (account.Who, error) {
	who, _ := s.user(ctx, access)
	return account.Who{Name: who.Name}, nil
}

func (s *site) HasPage(address string) bool { return account.IsPageOf(address, "mdblist.com") }
