package trakt

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/account"
)

const (
	// Trakt takes one change a second from a person.
	pace = 1100 * time.Millisecond
	// The page that people allow the app on. Apps without a page of their own name this one.
	noPage = "urn:ietf:wg:oauth:2.0:oob"
)

// caller asks Trakt. What it sends and hears is never written into a log: it tells what somebody watches.
type caller struct {
	client string // The number of the app, which is no secret.
	auth   string
	api    string
	http   *http.Client
}

func newCaller(client, auth, api string) *caller {
	return &caller{client, auth, api, account.NewClient()}
}

// signIn asks the part of Trakt that knows the people. Every question there names the app.
func (c *caller) signIn(ctx context.Context, path string, question map[string]string, answer any) error {
	question["client_id"] = c.client
	return c.send(ctx, http.MethodPost, c.auth+path, "", question, answer)
}

func (c *caller) ask(ctx context.Context, method, path, token string, question, answer any) error {
	return c.send(ctx, method, c.api+path, token, question, answer)
}

func (c *caller) send(ctx context.Context, method, address, token string, question, answer any) error {
	var body []byte
	if question != nil {
		data, err := json.Marshal(question)
		if err != nil {
			return err
		}
		body = data
	}
	request, err := http.NewRequestWithContext(ctx, method, address, bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("trakt-api-version", "2")
	request.Header.Set("trakt-api-key", c.client)
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	data, err := account.Ask(c.http, request)
	if err != nil || answer == nil {
		return err
	}
	if json.Unmarshal(data, answer) != nil {
		return account.ErrNonsense
	}
	return nil
}

func (c *caller) Code(ctx context.Context) (account.Code, error) {
	var answer struct {
		Device   string `json:"device_code"`
		Code     string `json:"user_code"`
		URL      string `json:"verification_url"`
		Expires  int64  `json:"expires_in"`
		Interval int64  `json:"interval"`
	}
	err := c.signIn(ctx, "/oauth/device/code", map[string]string{}, &answer)
	return account.Code{
		Device: answer.Device, Shown: answer.Code, URL: answer.URL,
		Life: account.Seconds(answer.Expires, time.Hour), Every: account.Seconds(answer.Interval, time.Minute),
	}, err
}

// Tokens has the answers of Trakt in its numbers, without words.
func (c *caller) Tokens(ctx context.Context, device string) (account.Tokens, error) {
	var got account.Tokens
	err := c.signIn(ctx, "/oauth/device/token", map[string]string{"code": device}, &got)
	switch status := account.StatusOf(err); {
	case status == http.StatusTooManyRequests:
		return got, account.ErrSlower
	case status == http.StatusBadRequest || account.IsAway(err):
		return got, account.ErrNotYet
	}
	return got, err
}

func (c *caller) Renew(ctx context.Context, refresh string) (account.Tokens, error) {
	var got account.Tokens
	err := c.signIn(ctx, "/oauth/token", map[string]string{"refresh_token": refresh, "redirect_uri": noPage, "grant_type": "refresh_token"}, &got)
	return got, err
}

func (c *caller) Revoke(ctx context.Context, access string) error {
	return c.signIn(ctx, "/oauth/revoke", map[string]string{"token": access}, nil)
}

func (c *caller) Who(ctx context.Context, access string) (account.Who, error) {
	var answer struct {
		User struct {
			Name string `json:"username"`
			IDs  struct {
				UUID string `json:"uuid"`
				Slug string `json:"slug"`
			} `json:"ids"`
		} `json:"user"`
	}
	if err := c.ask(ctx, http.MethodGet, "/users/settings", access, nil, &answer); err != nil {
		return account.Who{}, err
	}
	user := answer.User
	return account.Who{ID: cmp.Or(user.IDs.UUID, user.IDs.Slug), Name: user.Name}, nil
}

func (c *caller) HasPage(address string) bool { return account.IsPageOf(address, "trakt.tv") }
