package unpack

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math"
	"net"
	"net/http"
	"net/url"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/gateway"
	"github.com/rivulet-kodi/rivulet-engine/internal/netguard"
)

const (
	// headSize is how much of a file comes with the question how big it is. The lists of a volume are in it.
	headSize = 64 << 10
	// silence is how long a server may say nothing.
	silence = 30 * time.Second
)

// newClient returns the client for the servers that an add-on names. Only public addresses are reached, at
// the moment of the connection too: a name can lead somewhere else the second time.
func newClient(onlyPublic bool) *http.Client {
	dialer := &net.Dialer{Timeout: 10 * time.Second, Control: netguard.DialControl(onlyPublic)}
	return &http.Client{
		Transport: gateway.Wrap(&http.Transport{
			DialContext:            dialer.DialContext,
			TLSHandshakeTimeout:    10 * time.Second,
			ResponseHeaderTimeout:  silence,
			IdleConnTimeout:        time.Minute,
			MaxIdleConnsPerHost:    8,
			MaxResponseHeaderBytes: 64 << 10,
			DisableCompression:     true,
			ForceAttemptHTTP2:      true,
		}, onlyPublic),
		CheckRedirect: netguard.CheckRedirect,
	}
}

// webFile is a file on a server.
type webFile struct {
	client  *http.Client
	agent   string
	address string
	title   string

	preparing sync.Mutex

	mu     sync.Mutex
	direct string // Where the address led to the last time.
	size   int64  // 0 before the first answer
	head   []byte
}

func newWebFile(client *http.Client, agent, address string) (*webFile, error) {
	u, err := url.Parse(address)
	if err != nil || u.Scheme != "http" && u.Scheme != "https" || u.Host == "" {
		return nil, errors.New("not an address of a server")
	}
	return &webFile{client: client, agent: agent, address: address, title: path.Base(u.Path)}, nil
}

func (f *webFile) name() string { return f.title }

func (f *webFile) prepare(ctx context.Context) (int64, error) {
	f.preparing.Lock()
	defer f.preparing.Unlock()
	f.mu.Lock()
	known, size := f.head != nil, f.size
	f.mu.Unlock()
	if known {
		return size, nil
	}
	var err error
	for try := range tries {
		if !pause(ctx, try) {
			return 0, ctx.Err()
		}
		var body io.ReadCloser
		var size int64
		if body, size, err = f.ask(ctx, f.address, 0, headSize); err != nil {
			if final(err) || unreachable(err) && try > 0 {
				break
			}
			continue
		}
		head := make([]byte, min(size, headSize))
		_, err = io.ReadFull(body, head)
		_ = body.Close()
		if err == nil {
			f.mu.Lock()
			f.head, f.size = head, size
			f.mu.Unlock()
			return size, nil
		}
	}
	return 0, err
}

func (f *webFile) open(ctx context.Context, off, length int64) (io.ReadCloser, error) {
	if off < 0 || length < 0 || off > math.MaxInt64-length {
		return nil, io.ErrUnexpectedEOF
	}
	f.mu.Lock()
	direct, size, head := f.direct, f.size, f.head
	f.mu.Unlock()
	if off+length <= int64(len(head)) {
		return io.NopCloser(bytes.NewReader(head[off : off+length])), nil
	}
	if direct != "" {
		body, total, err := f.ask(ctx, direct, off, length)
		if err == nil && (total == size || size == 0) {
			return body, nil
		}
		if err == nil {
			_ = body.Close()
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		// The address the server led to is used up. The first one leads to a new one.
		f.mu.Lock()
		if f.direct == direct {
			f.direct = ""
		}
		f.mu.Unlock()
	}
	body, total, err := f.ask(ctx, f.address, off, length)
	if err != nil {
		return nil, err
	}
	if size != 0 && total != size {
		_ = body.Close()
		return nil, errors.New("the file on the server is another one now")
	}
	return body, nil
}

var errWhole = errors.New("the server doesn't send parts of a file")

// statusError is an answer of a server that isn't the file.
type statusError int

func (e statusError) Error() string { return fmt.Sprintf("the server answered %d", int(e)) }

// passing reports whether the server may answer differently in a moment.
func (e statusError) passing() bool { return e == 429 || e >= 500 }

// final reports whether to ask again would give the same answer.
func final(err error) bool {
	var refused statusError
	return errors.Is(err, errWhole) || errors.As(err, &refused) && !refused.passing()
}

// unreachable reports whether there is no way to the server.
func unreachable(err error) bool {
	var failed *net.OpError
	return errors.As(err, &failed) && failed.Op == "dial"
}

// ask sends one request. It returns the answer and the size of the whole file.
func (f *webFile) ask(ctx context.Context, address string, off, length int64) (io.ReadCloser, int64, error) {
	ctx, cancel := context.WithCancel(ctx)
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		cancel()
		return nil, 0, errors.New("not an address of a server")
	}
	netguard.Tidy(r.URL)
	r.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", off, off+length-1))
	if f.agent != "" {
		r.Header.Set("User-Agent", f.agent)
	}
	response, err := f.client.Do(r)
	if err != nil {
		cancel()
		return nil, 0, withoutAddress(err)
	}
	fail := func(err error) (io.ReadCloser, int64, error) {
		_ = response.Body.Close()
		cancel()
		return nil, 0, err
	}
	if response.StatusCode == http.StatusOK {
		return fail(errWhole)
	}
	if response.StatusCode != http.StatusPartialContent {
		return fail(statusError(response.StatusCode))
	}
	var first, last, size int64
	if n, _ := fmt.Sscanf(strings.ToLower(response.Header.Get("Content-Range")), "bytes %d-%d/%d", &first, &last, &size); n != 3 || first != off || last < first || size <= last {
		return fail(errors.New("the server sent another part than asked for"))
	}
	f.mu.Lock()
	if f.size == 0 {
		f.size = size
	}
	if u := response.Request.URL.String(); u != address && address == f.address {
		f.direct = u
	}
	f.mu.Unlock()
	timer := time.AfterFunc(silence, cancel)
	timer.Stop()
	return &answer{response.Body, cancel, timer}, size, nil
}

// withoutAddress returns the reason alone: the address can hold the key of an account, and the name of a
// file on this computer the name of its owner.
func withoutAddress(err error) error {
	var whole *url.Error
	if errors.As(err, &whole) {
		return whole.Err
	}
	var file *fs.PathError
	if errors.As(err, &file) {
		return file.Err
	}
	return err
}

// answer is given up when the server says nothing for too long. A viewer who pauses may take any time.
type answer struct {
	io.ReadCloser
	cancel context.CancelFunc
	timer  *time.Timer
}

func (a *answer) Read(p []byte) (int, error) {
	a.timer.Reset(silence)
	defer a.timer.Stop()
	return a.ReadCloser.Read(p)
}

func (a *answer) Close() error {
	a.cancel()
	return a.ReadCloser.Close()
}
