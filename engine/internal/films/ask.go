package films

import (
	"context"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"golang.org/x/sync/singleflight"
	"golang.org/x/time/rate"
)

const (
	maxAnswer = 8 << 20
	// The longest the viewer waits because TMDB is busy.
	maxPause = 3 * time.Second
	// How long nobody waits for TMDB after it was out of reach.
	quietTime = 20 * time.Second
	// How often one question goes out all the same, to see whether TMDB is back.
	lookTime = 2 * time.Second
	// How long somebody waits for a new answer where there is an old one.
	patience = 3 * time.Second
)

var (
	errRefused = errors.New("TMDB refused the key")
	errAway    = errors.New("TMDB is out of reach")
)

type busyError time.Duration

func (b busyError) Error() string { return "TMDB is busy" }

type laneKey struct{}

// inLane lets the questions wait for their turn among others of their kind, so that they leave room for the rest.
func inLane(ctx context.Context, lane *rate.Limiter) context.Context {
	return context.WithValue(ctx, laneKey{}, lane)
}

// ask sends one question to TMDB, or to our server when there is no key that works.
func (f *Films) ask(ctx context.Context, path string, query url.Values, answer any) error {
	if f.away.isQuiet() {
		return errAway
	}
	from, err := f.source()
	if err != nil {
		return err
	}
	if lane, _ := ctx.Value(laneKey{}).(*rate.Limiter); lane != nil {
		if err := lane.Wait(ctx); err != nil {
			return err
		}
	}
	leave, err := f.away.enter(ctx)
	if err != nil {
		return err
	}
	defer leave()
	err = f.get(ctx, from, path, query, answer)
	// Each key is refused once at most, so this comes to an end. Our server gets no key, and nobody comes after it.
	for errors.Is(err, errRefused) && from.key != "" {
		f.key.refuse(from.key)
		f.common.refuse(from.key)
		other, none := f.source()
		if none != nil {
			break
		}
		from = other
		err = f.get(ctx, from, path, query, answer)
	}
	var busy busyError
	if errors.As(err, &busy) && time.Duration(busy) <= maxPause {
		select {
		case <-time.After(time.Duration(busy)):
		case <-ctx.Done():
			return ctx.Err()
		}
		err = f.get(ctx, from, path, query, answer)
	}
	if err == nil || ctx.Err() == nil {
		f.away.hears(errors.Is(err, errAway))
	}
	return err
}

func (f *Films) get(ctx context.Context, from source, path string, query url.Values, answer any) error {
	if err := f.limit.Wait(ctx); err != nil {
		return err
	}
	values := url.Values{}
	maps.Copy(values, query)
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, from.address+path, nil)
	if err != nil {
		return err
	}
	switch {
	case from.key == "":
	case shortKey.MatchString(from.key):
		values.Set("api_key", from.key)
	default:
		request.Header.Set("Authorization", "Bearer "+from.key)
	}
	request.URL.RawQuery = values.Encode()
	request.Header.Set("Accept", "application/json")
	return f.read(request, answer)
}

// isClockWrong tells whether nobody could be reached because this computer believes that it is another year: then every
// certificate looks as if it is over, or not valid yet. A site that forgot to renew its own is over since a few days at most.
func isClockWrong(err error, now time.Time) bool {
	var invalid x509.CertificateInvalidError
	if !errors.As(err, &invalid) || invalid.Reason != x509.Expired || invalid.Cert == nil {
		return false
	}
	return now.Before(invalid.Cert.NotBefore) || now.After(invalid.Cert.NotAfter.AddDate(0, 1, 0))
}

func (f *Films) read(request *http.Request, answer any) error {
	response, err := f.client.Do(request)
	f.clock.Store(isClockWrong(err, time.Now()))
	if err != nil {
		return errAway // The error itself has the address in it, and that may have the key.
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusOK:
		if json.NewDecoder(io.LimitReader(response.Body, maxAnswer)).Decode(answer) != nil {
			return errors.New("an answer that can't be read")
		}
		return nil
	case http.StatusUnauthorized:
		return errRefused
	case http.StatusNotFound:
		return errNotHere
	case http.StatusTooManyRequests:
		seconds, err := strconv.ParseInt(response.Header.Get("Retry-After"), 10, 64)
		if err != nil {
			seconds = 1
		}
		// A number that large would not fit into a time.
		return busyError(time.Duration(min(max(seconds, 1), 3600)) * time.Second)
	}
	return fmt.Errorf("an answer with the status %d", response.StatusCode)
}

// age is how long an answer may be used.
type age struct {
	fresh time.Duration // So long nobody asks again.
	quick time.Duration // So long nobody waits: the old answer is given, and a new one comes for the next time.
}

// kept gives the answer from the disk if it is young enough, and an old one if there is no way to a new one.
func kept[T any](ctx context.Context, f *Films, name string, use age, ask func(context.Context) (T, error)) (T, error) {
	var old, none T
	if ctx.Err() != nil {
		return none, ctx.Err()
	}
	since, have := f.store.load(name, &old)
	if have && since < use.fresh {
		return old, nil
	}
	// Somebody who leaves doesn't take the answer away from others who wait for it, or who come later.
	lane, _ := ctx.Value(laneKey{}).(*rate.Limiter)
	again := make(chan singleflight.Result, 1)
	f.work.Go(func() {
		value, err, _ := f.flights.Do(name, func() (any, error) {
			answer, err := ask(inLane(f.ctx, lane))
			if err == nil {
				f.store.save(name, answer)
			}
			return answer, err
		})
		again <- singleflight.Result{Val: value, Err: err}
	})
	if have && since < use.quick {
		return old, nil
	}
	if have {
		var stop context.CancelFunc
		ctx, stop = context.WithTimeout(ctx, patience)
		defer stop()
	}
	var answer singleflight.Result
	select {
	case answer = <-again:
	case <-ctx.Done():
		answer.Err = ctx.Err()
	}
	if answer.Err == nil {
		return answer.Val.(T), nil
	}
	if have && !errors.Is(answer.Err, errNotHere) {
		return old, nil
	}
	return none, answer.Err
}
