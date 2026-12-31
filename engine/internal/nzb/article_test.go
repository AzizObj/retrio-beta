package nzb

import (
	"bytes"
	"context"
	"io"
	"net"
	"strings"
	"testing"
	"time"
)

// talk answers one connection: greeting first, then body for the first command.
func talk(t *testing.T, greeting, body io.Reader) ServerConfig {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = ln.Close() })
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		if _, err := io.Copy(conn, greeting); err != nil {
			return
		}
		if body == nil {
			return
		}
		_, _ = conn.Read(make([]byte, 100))
		_, _ = io.Copy(conn, body)
	}()
	return ServerConfig{Host: "127.0.0.1", Port: ln.Addr().(*net.TCPAddr).Port}
}

// endless repeats itself, and counts how much was taken.
type endless struct {
	text  string
	taken int64
}

func (e *endless) Read(p []byte) (int, error) {
	n := 0
	for n+len(e.text) <= len(p) {
		n += copy(p[n:], e.text)
	}
	e.taken += int64(n)
	return n, nil
}

func TestServersThatNeverStop(t *testing.T) {
	const enough = 64 << 20 // What is on its way in the network counts as well.
	greeting := &endless{text: "x"}
	started := time.Now()
	if _, err := dial(talk(t, greeting, nil)); err == nil {
		t.Error("a greeting without end is accepted")
	}
	article := string(buildYenc([]byte("a film")))
	for name, rest := range map[string]*endless{
		"a line":  {text: "x"},
		"the end": {text: "one more line\r\n"},
	} {
		c, err := dial(talk(t, strings.NewReader("200 welcome\r\n"), io.MultiReader(strings.NewReader("222 it comes\r\n"+article), rest)))
		if err != nil {
			t.Fatal(err)
		}
		_, err = c.Article(t.Context(), "a@b")
		if err == nil || !Broken(err) {
			t.Errorf("%s without end: %v", name, err)
		}
		c.Drop()
		if rest.taken > enough {
			t.Errorf("%s without end: %d bytes were read", name, rest.taken)
		}
	}
	if greeting.taken > enough {
		t.Errorf("%d bytes of a greeting were read", greeting.taken)
	}
	if took := time.Since(started); took > 20*time.Second {
		t.Errorf("it took %v", took)
	}
}

// A connection that ends in the middle can't be used again, also when the article is damaged besides.
func TestTheEndOfAnArticleIsMissing(t *testing.T) {
	good := buildYenc([]byte("a film"))
	for name, article := range map[string][]byte{"good": good, "damaged": bytes.Replace(good, []byte("size=6"), []byte("size=7"), 2)} {
		c, err := dial(talk(t, strings.NewReader("200 welcome\r\n"), io.MultiReader(strings.NewReader("222 it comes\r\n"), bytes.NewReader(article))))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := c.Article(t.Context(), "yenc:a@b"); err == nil || !Broken(err) {
			t.Errorf("%s: the connection counts as good: %v", name, err)
		}
		c.Drop()
	}
}

func TestAReplyHasLessRoomThanAnArticle(t *testing.T) {
	greeting := "200 " + strings.Repeat("x", 64<<10) + "\r\n"
	if c, err := DialContext(t.Context(), talk(t, strings.NewReader(greeting), nil)); err == nil {
		c.Drop()
		t.Error("an oversized greeting was accepted")
	}
}

func TestTooMuchAfterAnArticleEndsTheConnection(t *testing.T) {
	padding := strings.Repeat("one more line\r\n", 6000)
	body := io.MultiReader(strings.NewReader("222 it comes\r\n"), bytes.NewReader(buildYenc([]byte("a film"))), strings.NewReader(padding+".\r\n"))
	c, err := DialContext(t.Context(), talk(t, strings.NewReader("200 welcome\r\n"), body))
	if err != nil {
		t.Fatal(err)
	}
	defer c.Drop()
	if _, err := c.Article(t.Context(), "a@b"); err == nil || !Broken(err) {
		t.Errorf("oversized end of the body: %v", err)
	}
}

func TestViewerDoesNotWaitForTheFullBodyDeadlineAfterYend(t *testing.T) {
	c, server := makeClient(t)
	defer c.Drop()
	defer server.Close()
	go func() {
		var command [128]byte
		if _, err := server.Read(command[:]); err == nil {
			_, _ = io.WriteString(server, "222 it comes\r\n")
			_, _ = server.Write(buildYenc([]byte("a film")))
		}
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
	defer cancel()
	if _, err := c.Article(ctx, "a@b"); err == nil || !Broken(err) || ctx.Err() != nil {
		t.Errorf("the article did not end at the drain deadline: %v", err)
	}
}
