package saved

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// Servers know the player by this name, and they give the film to the player.
	userAgent = "libmpv"

	mostExtras   = 40
	largestExtra = 16 << 20
	extrasAtOnce = 4

	pieceSize = 256 << 10
	// The end of what is here is read again, to see that the server still has the same file.
	overlap = 64 << 10
	// What the computer had not written yet when it went off is less than this.
	syncSize = 64 << 20
	stepBack = 2 * syncSize
	// A server that begins from the start again and again never gets to the end.
	mostStarts = 4
	// Room that is left for the rest of the computer comes on top of this.
	spareRoom = 64 << 20
)

type times struct {
	silent     time.Duration // Without a byte. Then another request is better.
	firstPause time.Duration
	lastPause  time.Duration
	extra      time.Duration
	tick       time.Duration // How often the speed is counted.
	busy       time.Duration // How often a film that waits for the player looks again.
	patience   time.Duration // Without anything new. Then it is the turn of another film.
	look       time.Duration // How often it looks for what is still missing, or still has to go.
}

var usualTimes = times{
	silent: 20 * time.Second, firstPause: 2 * time.Second, lastPause: time.Minute,
	extra: 30 * time.Second, tick: time.Second, busy: 500 * time.Millisecond,
	patience: 90 * time.Second, look: 10 * time.Minute,
}

var (
	errAgain = errors.New("the file has to be asked for again")
	errLater = errors.New("another film has its turn")
	errAtEnd = errors.New("nothing came after what is here")
)

// fetch brings a film with all that belongs to it. It only ends without it when nothing but the person can help.
func (m *Manager) fetch(ctx context.Context, r *record) error {
	// The pictures and subtitles come beside the film, so one that doesn't answer holds nothing up.
	extrasCtx, giveUp := context.WithCancel(ctx)
	extras := make(chan struct{})
	go func() {
		defer close(extras)
		m.fetchExtras(extrasCtx, r)
	}()
	defer func() {
		timer := time.AfterFunc(m.config.times.extra, giveUp)
		<-extras
		timer.Stop()
		giveUp()
	}()
	file, err := os.OpenFile(m.path(r.ID, partFile), os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return failDisk
	}
	defer file.Close()

	pause, since := m.config.times.firstPause, time.Now()
	var tries tries
	for {
		before := m.doneOf(r)
		err := m.fetchPart(ctx, r, file, &tries)
		if err == nil {
			break
		}
		var why failure
		if ctx.Err() != nil || errors.As(err, &why) {
			return err
		}
		if errors.Is(err, errAgain) {
			continue
		}
		if m.doneOf(r) > before {
			pause, since = m.config.times.firstPause, time.Now()
		}
		if time.Since(since) >= m.config.times.patience && m.othersWait() {
			return errLater
		}
		m.setStalled(r, true)
		if err := wait(ctx, pause); err != nil {
			return err
		}
		pause = min(2*pause, m.config.times.lastPause)
	}

	if file.Sync() != nil || file.Close() != nil || os.Rename(m.path(r.ID, partFile), m.path(r.ID, filmFile)) != nil {
		return failDisk
	}
	return nil
}

func wait(ctx context.Context, pause time.Duration) error {
	timer := time.NewTimer(pause)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (m *Manager) doneOf(r *record) int64 {
	m.mu.Lock()
	defer m.mu.Unlock()
	return r.Done
}

func (m *Manager) setStalled(r *record, isStalled bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r.Stalled = isStalled
	if isStalled {
		r.Speed = 0
	}
}

func (m *Manager) ask(ctx context.Context, link string) (*http.Request, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, link, nil)
	if err != nil {
		return nil, failLink
	}
	request.Header.Set("User-Agent", userAgent)
	request.Header.Set("Accept-Encoding", "identity")
	return request, nil
}

// tries is what is known of a server while a film comes.
type tries struct {
	starts, mismatches int
	// The end of what is here is the same as there, and nothing came after it. The next question is only for what follows.
	isAtEnd bool
}

// fetchPart asks once, and takes what comes until it is over.
func (m *Manager) fetchPart(ctx context.Context, r *record, file *os.File, tries *tries) error {
	have, err := file.Seek(0, io.SeekEnd)
	if err != nil {
		return failDisk
	}
	m.mu.Lock()
	link, size := r.Link, r.Size
	m.mu.Unlock()
	if size > 0 && have > size {
		return m.cut(r, file, 0)
	}
	again := min(have, overlap)
	if tries.isAtEnd {
		again = 0
	}
	from := have - again

	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	request, err := m.ask(ctx, link)
	if err != nil {
		return err
	}
	request.Header.Set("Range", fmt.Sprintf("bytes=%d-", from))
	silence := time.AfterFunc(m.config.times.silent, cancel)
	defer silence.Stop()
	answer, err := m.config.Client.Do(request)
	if err != nil {
		return errors.New("no answer") // The words of the client have the link in them.
	}
	defer answer.Body.Close()

	total, err := m.read(answer, from)
	isAtEnd := tries.isAtEnd
	tries.isAtEnd = false
	switch {
	case isAtEnd && (answer.StatusCode == http.StatusRequestedRangeNotSatisfiable || answer.StatusCode == http.StatusOK && (total == 0 || total == have)):
		m.whole(r, have) // There is nothing after it.
		return nil
	case isAtEnd && errors.Is(err, errAgain):
		return failLink // It gives the same part, whatever it is asked for.
	case errors.Is(err, errAgain) && have > 0:
		return m.cut(r, file, 0)
	case errors.Is(err, errAgain):
		return failLink
	case err != nil:
		return err
	}
	if size > 0 && total > 0 && total != size && have > 0 { // Another file.
		if tries.starts++; tries.starts >= mostStarts {
			return failLink
		}
		return m.restart(r, file)
	}
	if answer.StatusCode == http.StatusOK {
		// It only sends whole files.
		if tries.starts++; tries.starts >= mostStarts {
			return failLink
		}
		if have > 0 {
			if err := m.cut(r, file, 0); !errors.Is(err, errAgain) {
				return err
			}
			have, again = 0, 0
		}
	}
	if total > 0 && total-have > m.config.Room()-spareRoom {
		return failRoom
	}
	m.learn(r, total, answer)

	if again > 0 {
		if same, err := isSame(file, answer.Body, from, again); err != nil {
			return err
		} else if !same {
			// The computer went off in the middle of it, or this is another file of the same size.
			if tries.mismatches++; tries.mismatches > 2 {
				have = 0
			}
			return m.cut(r, file, max(0, have-stepBack))
		}
	}
	isPart := answer.StatusCode == http.StatusPartialContent
	err = m.take(ctx, r, file, answer.Body, have, total, isPart, isAtEnd, silence)
	if errors.Is(err, errAtEnd) {
		tries.isAtEnd = true
		return errAgain
	}
	return err
}

// read tells how large the whole file is, or 0 if the server didn't say. errAgain is for a part that doesn't fit.
func (m *Manager) read(answer *http.Response, from int64) (int64, error) {
	switch code := answer.StatusCode; {
	case code == http.StatusPartialContent:
		start, total, ok := rangeOf(answer.Header.Get("Content-Range"))
		if !ok || start != from {
			return 0, errAgain
		}
		return total, kindOf(answer)
	case code == http.StatusOK:
		return max(0, answer.ContentLength), kindOf(answer)
	case code == http.StatusRequestedRangeNotSatisfiable:
		return 0, errAgain
	case code >= 400 && code < 500 && code != http.StatusRequestTimeout && code != http.StatusTooEarly && code != http.StatusTooManyRequests:
		return 0, failLink
	default:
		return 0, fmt.Errorf("the server answered %d", code)
	}
}

// kindOf refuses what is no film: a page with an error on it, or a list of parts.
func kindOf(answer *http.Response) error {
	kind, _, _ := mime.ParseMediaType(answer.Header.Get("Content-Type"))
	isList := strings.Contains(kind, "mpegurl") || strings.HasSuffix(kind, "dash+xml")
	if isList || strings.HasPrefix(kind, "text/") || strings.HasPrefix(kind, "image/") || kind == "application/json" {
		return failKind
	}
	return nil
}

// rangeOf reads "bytes 5-9/10".
func rangeOf(header string) (start, total int64, ok bool) {
	rest, isBytes := strings.CutPrefix(header, "bytes ")
	span, size, hasSize := strings.Cut(rest, "/")
	first, _, hasEnd := strings.Cut(span, "-")
	start, err := strconv.ParseInt(first, 10, 64)
	if !isBytes || !hasSize || !hasEnd || err != nil {
		return 0, 0, false
	}
	total, err = strconv.ParseInt(size, 10, 64)
	return start, max(0, total), err == nil || size == "*"
}

// cut leaves the first part of the file, and has the rest asked for again.
func (m *Manager) cut(r *record, file *os.File, to int64) error {
	if file.Truncate(to) != nil {
		return failDisk
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	r.Done = to
	return errAgain
}

func (m *Manager) restart(r *record, file *os.File) error {
	m.mu.Lock()
	r.Size = 0
	m.mu.Unlock()
	return m.cut(r, file, 0)
}

func (m *Manager) learn(r *record, total int64, answer *http.Response) {
	m.mu.Lock()
	defer m.mu.Unlock()
	kind, _, _ := mime.ParseMediaType(answer.Header.Get("Content-Type"))
	if r.Size == total && r.Kind == kind {
		return
	}
	r.Size, r.Kind = total, kind
	_ = m.save(r) // It is written again at the end.
}

// isSame compares the end of the file with what the server has there.
func isSame(file *os.File, body io.Reader, from, count int64) (bool, error) {
	ours, theirs := make([]byte, count), make([]byte, count)
	if _, err := file.ReadAt(ours, from); err != nil {
		return false, failDisk
	}
	if _, err := io.ReadFull(body, theirs); err != nil {
		return false, errors.New("the server stopped")
	}
	return bytes.Equal(ours, theirs), nil
}

// take writes what comes to the end of the file. A part of a film whose size nobody says can be any part of it, so the film is
// whole when a question for what follows brings nothing.
func (m *Manager) take(ctx context.Context, r *record, file *os.File, body io.Reader, have, total int64, isPart, isAtEnd bool, silence *time.Timer) error {
	if _, err := file.Seek(have, io.SeekStart); err != nil {
		return failDisk
	}
	piece, isNew := make([]byte, pieceSize), false
	unsafe, counted, since := int64(0), int64(0), time.Now()
	for {
		// The server isn't silent while nobody asks it.
		silence.Stop()
		for m.config.Busy() {
			m.count(r, have, 0)
			m.setStalled(r, false)
			if err := wait(ctx, m.config.times.busy); err != nil {
				return err
			}
			counted, since = 0, time.Now()
		}
		silence.Reset(m.config.times.silent)
		count, err := body.Read(piece)
		if count > 0 {
			if _, err := file.Write(piece[:count]); err != nil {
				if m.config.Room() < spareRoom {
					return failRoom
				}
				return failDisk
			}
			have += int64(count)
			if !isNew {
				isNew = true
				m.moved(r)
			}
			counted += int64(count)
			if unsafe += int64(count); unsafe >= syncSize {
				unsafe = 0
				if file.Sync() != nil {
					return failDisk
				}
				if total == 0 && m.config.Room() < spareRoom {
					return failRoom
				}
			}
		}
		if passed := time.Since(since); passed >= m.config.times.tick {
			m.count(r, have, int64(float64(counted)/passed.Seconds()))
			counted, since = 0, time.Now()
		}
		switch {
		case total > 0 && have > total: // It said another size than it has.
			_ = m.restart(r, file)
			return failLink
		case total == 0 && err == io.EOF && have > 0 && isPart && !isAtEnd && !isNew:
			return errAtEnd
		case total > 0 && have == total, total == 0 && err == io.EOF && have > 0 && (!isPart || isAtEnd && !isNew):
			m.whole(r, have)
			return nil
		case err != nil:
			m.count(r, have, 0)
			return errors.New("the server stopped")
		}
	}
}

// moved is for a server that gives something new. One that only answers has not earned its turn, and is as silent as before.
func (m *Manager) moved(r *record) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r.turns, r.missed, r.Stalled = 0, 0, false
}

func (m *Manager) count(r *record, have, speed int64) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r.Done, r.Speed = have, speed
}

func (m *Manager) whole(r *record, have int64) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r.Done, r.Size = have, have
}

// fetchExtras brings the pictures and subtitles that are not here yet. A film plays without them.
func (m *Manager) fetchExtras(ctx context.Context, r *record) {
	m.mu.Lock()
	links := map[string]string{}
	for key, link := range r.Links {
		links[key] = link
	}
	m.mu.Unlock()
	var asking sync.WaitGroup
	turns := make(chan struct{}, extrasAtOnce)
	for key, link := range links {
		turns <- struct{}{}
		asking.Go(func() {
			defer func() { <-turns }()
			if kind, err := m.fetchExtra(ctx, r.ID, key, link); err == nil {
				m.keepExtra(r, key, kind)
			}
		})
	}
	asking.Wait()
}

func (m *Manager) keepExtra(r *record, key, kind string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, extras := range [][]Extra{r.Pictures, r.Subtitles} {
		for i := range extras {
			if extras[i].Key == key {
				extras[i].Here, extras[i].Kind = true, kind
			}
		}
	}
	delete(r.Links, key)
	_ = m.save(r) // It is asked for again.
}

func (m *Manager) fetchExtra(ctx context.Context, id, key, link string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, m.config.times.extra)
	defer cancel()
	request, err := m.ask(ctx, link)
	if err != nil {
		return "", err
	}
	answer, err := m.config.Client.Do(request)
	if err != nil {
		return "", err
	}
	defer answer.Body.Close()
	data, err := io.ReadAll(io.LimitReader(answer.Body, largestExtra+1))
	if err != nil || answer.StatusCode != http.StatusOK || len(data) == 0 || len(data) > largestExtra {
		return "", errors.New("it didn't come")
	}
	kind := "text/plain; charset=utf-8"
	if isName(key) {
		// What the server calls it doesn't matter. The page gets nothing but a picture.
		if kind = http.DetectContentType(data); !strings.HasPrefix(kind, "image/") {
			return "", failKind
		}
	}
	return kind, writeWhole(m.path(id, key), data)
}
