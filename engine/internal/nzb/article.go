package nzb

import (
	"context"
	"errors"
	"io"
	"net"
	"net/textproto"
)

// Article is one decoded article: a piece of a file.
type Article struct {
	Data    []byte
	Name    string // of the file
	Begin   int64  // where the piece belongs in the file
	Size    int64  // of the whole file
	HasPart bool   // whether the article gives a position
}

// maxArticle is far more than any server takes for one article.
const maxArticle = 8 << 20

// Article fetches one article. When ctx ends first, the connection is closed.
func (c *Client) Article(ctx context.Context, id string) (*Article, error) {
	stop := context.AfterFunc(ctx, c.abort)
	defer stop()
	data := make(capped, 0, 768<<10)
	header, _, err := c.body(id, func(yencHeader) (io.Writer, error) { return &data, nil })
	if err != nil {
		return nil, err
	}
	a := &Article{Data: data, Name: header.Name, Size: header.Size, HasPart: header.HasPart}
	if header.HasPart {
		a.Begin = header.Begin - 1
	}
	return a, nil
}

type capped []byte

func (b *capped) Write(p []byte) (int, error) {
	if len(*b)+len(p) > maxArticle {
		return 0, errors.New("yenc: the article is too big")
	}
	*b = append(*b, p...)
	return len(p), nil
}

// metered stops a server that doesn't stop: a line, or the rest of an article, would be read as long as it
// goes on. Each exchange gets its own byte limit.
type metered struct {
	net.Conn
	left int64
}

func (m *metered) Read(p []byte) (int, error) {
	if m.left <= 0 {
		return 0, errors.New("nntp: the server sends too much")
	}
	n, err := m.Conn.Read(p[:min(int64(len(p)), m.left)])
	m.left -= int64(n)
	return n, err
}

// Broken reports whether the connection can't be used any more after err. Otherwise the server only
// doesn't have the article, or a damaged one.
func Broken(err error) bool {
	var answer *textproto.Error
	var article articleError
	return err != nil && !errors.As(err, &answer) && !errors.As(err, &article)
}

// articleError is returned after the entire body and its terminator were read.
type articleError struct{ error }

func (e articleError) Unwrap() error { return e.error }

// Drop closes the connection without a word. Close is for one that still works.
func (c *Client) Drop() { c.abort() }
