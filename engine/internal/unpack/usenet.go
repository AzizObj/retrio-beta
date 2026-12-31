package unpack

import (
	"cmp"
	"context"
	"errors"
	"io"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/nzb"
)

const (
	maxLines = 30               // connections to one provider
	idleLine = 45 * time.Second // Providers count the open connections of an account.
	restTime = 30 * time.Second
	newsRoom = 32 << 20 // how much memory the articles may take
)

var (
	errProvider = errors.New("not an address of a news server")
	errMissing  = errors.New("no news server has the article")
)

// provider is a news server, and the connections to it.
type provider struct {
	config nzb.ServerConfig
	ctx    context.Context
	stop   context.CancelFunc
	mu     sync.Mutex    // Returning a connection and closing the provider are exclusive.
	ready  chan line     // connections that wait for work
	free   chan struct{} // how many more there may be
	open   atomic.Int32
	rest   atomic.Int64 // Until then the others are asked first: it can't be reached, or refuses the account.
	tidy   *time.Timer
}

// noLine is why there is no connection. It says nothing about the article.
type noLine struct{ error }

func (n noLine) Unwrap() error { return n.error }

type line struct {
	client *nzb.Client
	since  time.Time
}

// newProvider reads nntps://user:password@host:563/20. The number at the end is how many connections the
// account may have.
func newProvider(address string, control func(network, address string, c syscall.RawConn) error) (*provider, error) {
	u, err := url.Parse(strings.TrimSpace(address))
	if err != nil || u.Hostname() == "" || u.Scheme != "nntp" && u.Scheme != "nntps" {
		return nil, errProvider // The reason would hold the password.
	}
	config := nzb.ServerConfig{Host: u.Hostname(), SSL: u.Scheme == "nntps", User: u.User.Username(), Control: control}
	config.Pass, _ = u.User.Password()
	if port := u.Port(); port != "" {
		if config.Port, err = strconv.Atoi(port); err != nil || config.Port > 65535 {
			return nil, errProvider
		}
	}
	lines, err := strconv.Atoi(strings.Trim(u.Path, "/"))
	if err != nil {
		lines = 8
	}
	lines = min(max(lines, 1), maxLines)
	ctx, stop := context.WithCancel(context.Background())
	p := &provider{config: config, ctx: ctx, stop: stop, ready: make(chan line, lines), free: make(chan struct{}, lines)}
	for range lines {
		p.free <- struct{}{}
	}
	p.tidy = time.AfterFunc(idleLine, func() { p.hangUp(true) })
	return p, nil
}

// article fetches one article. Once it is on its way it is taken to the end, also when nobody wants it any
// more: closing the connection and opening another takes longer, and some providers count both for a while.
func (p *provider) article(ctx context.Context, id string) (*nzb.Article, error) {
	for {
		l, err := p.take(ctx)
		if err != nil {
			return nil, err
		}
		fresh := l.client == nil
		if fresh {
			if l.client, err = nzb.DialContext(p.ctx, p.config); err != nil {
				if p.open.Load() > 0 { // The server takes no more connections than it has.
					go func() {
						select {
						case <-time.After(restTime):
							p.free <- struct{}{}
						case <-p.ctx.Done():
						}
					}()
					continue
				}
				p.rest.Store(time.Now().Add(restTime).UnixNano())
				p.free <- struct{}{}
				return nil, noLine{err}
			}
			p.open.Add(1)
		}
		a, err := l.client.Article(p.ctx, id)
		if err == nil || !nzb.Broken(err) {
			p.mu.Lock()
			if p.ctx.Err() == nil {
				p.ready <- line{l.client, time.Now()}
				p.tidy.Reset(idleLine)
			} else {
				p.drop(l)
			}
			p.mu.Unlock()
			return a, err
		}
		p.drop(l)
		if fresh {
			return nil, err
		}
	}
}

// take returns a connection, or an empty line to open one on.
func (p *provider) take(ctx context.Context) (line, error) {
	for {
		if err := ctx.Err(); err != nil {
			return line{}, err
		}
		if err := p.ctx.Err(); err != nil {
			return line{}, err
		}
		var l line
		select {
		case l = <-p.ready:
		default:
			select {
			case l = <-p.ready:
			case <-p.free:
				return line{}, nil
			case <-ctx.Done():
				return line{}, ctx.Err()
			case <-p.ctx.Done():
				return line{}, p.ctx.Err()
			}
		}
		if time.Since(l.since) < idleLine {
			return l, nil
		}
		p.drop(l)
	}
}

func (p *provider) drop(l line) {
	l.client.Drop()
	p.open.Add(-1)
	p.free <- struct{}{}
}

// hangUp closes the connections that nobody used for a while.
func (p *provider) hangUp(graceful bool) {
	for {
		select {
		case l := <-p.ready:
			if graceful {
				_ = l.client.Close()
				p.open.Add(-1)
				p.free <- struct{}{}
			} else {
				p.drop(l)
			}
		default:
			return
		}
	}
}

func (p *provider) close() {
	p.mu.Lock()
	p.stop()
	p.tidy.Stop()
	p.mu.Unlock()
	p.hangUp(false)
}

// usenet fetches articles and keeps the last ones.
type usenet struct {
	providers []*provider

	mu      sync.Mutex
	kept    map[string]*shared[*nzb.Article]
	order   []string // the oldest first
	biggest int
}

func newUsenet(providers []*provider) *usenet {
	return &usenet{providers: providers, kept: map[string]*shared[*nzb.Article]{}, biggest: 768 << 10}
}

func (u *usenet) article(ctx context.Context, id string) (*nzb.Article, error) {
	u.mu.Lock()
	k := u.kept[id]
	if k == nil {
		k = &shared[*nzb.Article]{}
		u.kept[id] = k
	} else {
		u.order = slices.DeleteFunc(u.order, func(other string) bool { return other == id })
	}
	u.order = append(u.order, id)
	for len(u.order) > 4 && len(u.order)*u.biggest > newsRoom {
		delete(u.kept, u.order[0])
		u.order = u.order[1:]
	}
	u.mu.Unlock()
	return k.get(ctx, func(ctx context.Context) (*nzb.Article, error) { return u.fetch(ctx, id) })
}

// fetch asks one provider after the other.
func (u *usenet) fetch(ctx context.Context, id string) (*nzb.Article, error) {
	now := time.Now().UnixNano()
	order := slices.Clone(u.providers)
	slices.SortStableFunc(order, func(a, b *provider) int {
		return cmp.Compare(max(a.rest.Load(), now), max(b.rest.Load(), now))
	})
	missing := error(errMissing)
	for _, p := range order {
		a, err := p.article(ctx, id)
		if err == nil {
			u.mu.Lock()
			u.biggest = max(u.biggest, len(a.Data))
			u.mu.Unlock()
			return a, nil
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if _, none := err.(noLine); none || nzb.Broken(err) {
			missing = err
		}
	}
	return nil, missing
}

// close hangs up everywhere.
func (u *usenet) close() {
	for _, p := range u.providers {
		p.close()
	}
}

// newsFile is a file that was cut into articles. All but the last have the same size.
type newsFile struct {
	news  *usenet
	title string
	ids   []string // "" for one that the list doesn't name

	shape shared[newsShape]

	mu   sync.Mutex
	lost map[int]struct{} // the places nobody has an article for
}

type newsShape struct{ size, piece int64 }

func (f *newsFile) name() string { return f.title }

func (f *newsFile) prepare(ctx context.Context) (int64, error) {
	shape, err := f.shape.get(ctx, f.measure)
	return shape.size, err
}

func (f *newsFile) measure(ctx context.Context) (newsShape, error) {
	// All but the last article say the same. If the first is missing, that is only a flaw as well.
	first, err := f.article(ctx, 0)
	for place := 1; errors.Is(err, errMissing) && place < min(4, len(f.ids)-1); place++ {
		first, err = f.article(ctx, place)
	}
	if err != nil {
		return newsShape{}, err
	}
	count, piece, size := int64(len(f.ids)), int64(len(first.Data)), first.Size
	if piece == 0 {
		return newsShape{}, errMissing
	}
	if size <= (count-1)*piece || size > count*piece { // What it says can't be true.
		last, err := f.article(ctx, len(f.ids)-1)
		if err != nil {
			return newsShape{}, err
		}
		if size = (count-1)*piece + int64(len(last.Data)); size > count*piece {
			return newsShape{}, errors.New("the articles have different sizes")
		}
	}
	return newsShape{size, piece}, nil
}

// article fetches the article at a place. It fails with errMissing if nobody has it.
func (f *newsFile) article(ctx context.Context, place int) (*nzb.Article, error) {
	id := f.ids[place]
	if id == "" {
		return nil, errMissing
	}
	var err error
	for try := range tries {
		if !pause(ctx, try) {
			return nil, ctx.Err()
		}
		var a *nzb.Article
		if a, err = f.news.article(ctx, id); err == nil || errors.Is(err, errMissing) {
			return a, err
		}
		if none, ok := err.(noLine); ok && (!nzb.Broken(none.error) || unreachable(err) && try > 0) {
			return nil, err // The account is refused, or there is no way to the server.
		}
	}
	return nil, err
}

// data returns what belongs at a place. A few missing articles are only a flaw in the picture: they are
// filled with zeros.
func (f *newsFile) data(ctx context.Context, shape newsShape, place int) ([]byte, error) {
	off := int64(place) * shape.piece
	size := min(shape.piece, shape.size-off)
	a, err := f.article(ctx, place)
	if err != nil && !errors.Is(err, errMissing) {
		return nil, err
	}
	right := err == nil && (!a.HasPart || a.Begin == off)
	if right && int64(len(a.Data)) == size {
		return a.Data, nil
	}
	f.mu.Lock()
	if f.lost == nil {
		f.lost = map[int]struct{}{}
	}
	f.lost[place] = struct{}{}
	many := len(f.lost) > max(3, len(f.ids)/50)
	f.mu.Unlock()
	if many {
		return nil, errMissing
	}
	block := make([]byte, size)
	if right {
		copy(block, a.Data)
	}
	return block, nil
}

func (f *newsFile) open(ctx context.Context, off, length int64) (io.ReadCloser, error) {
	shape, err := f.shape.get(ctx, f.measure)
	if err != nil {
		return nil, err
	}
	if off < 0 || length <= 0 || off > shape.size-length {
		return nil, io.ErrUnexpectedEOF
	}
	ctx, stop := context.WithCancel(ctx)
	return &newsReader{
		ctx: ctx, stop: stop, file: f, shape: shape,
		next: int(off / shape.piece), last: int((off + length - 1) / shape.piece),
		skip: off % shape.piece, left: length,
	}, nil
}

// newsReader reads articles one after the other, while the next ones are on their way.
type newsReader struct {
	ctx    context.Context
	stop   context.CancelFunc
	file   *newsFile
	shape  newsShape
	next   int // The next article to ask for,
	last   int // and the last one.
	taken  int
	coming []chan arrived
	block  []byte
	skip   int64
	left   int64
}

type arrived struct {
	data []byte
	err  error
}

func (r *newsReader) Read(p []byte) (int, error) {
	if r.left == 0 {
		return 0, io.EOF
	}
	if len(r.block) == 0 {
		r.askAhead()
		select {
		case a := <-r.coming[0]:
			if a.err != nil {
				return 0, a.err
			}
			r.coming = r.coming[1:]
			r.taken++
			r.block = a.data[r.skip:]
			r.skip = 0
		case <-r.ctx.Done():
			return 0, r.ctx.Err()
		}
		r.askAhead()
	}
	n := copy(p[:min(int64(len(p)), r.left)], r.block)
	r.block = r.block[n:]
	r.left -= int64(n)
	return n, nil
}

func (r *newsReader) askAhead() {
	// Three quarters of the room: the rest is for what was just read, a player goes back a little. It begins
	// with a few: a player often only takes a look and jumps, and what is on its way then holds up the next.
	ahead := max(2, min(4+2*r.taken, 2*cap(r.file.news.providers[0].free), int(newsRoom*3/4/r.shape.piece)))
	for len(r.coming) < ahead && r.next <= r.last {
		place, box := r.next, make(chan arrived, 1)
		r.next++
		r.coming = append(r.coming, box)
		go func() {
			data, err := r.file.data(r.ctx, r.shape, place)
			box <- arrived{data, err}
		}()
	}
}

func (r *newsReader) Close() error {
	r.stop()
	return nil
}
