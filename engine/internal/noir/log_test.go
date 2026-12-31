package noir

import (
	"bytes"
	"errors"
	"log/slog"
	"strings"
	"testing"
)

func TestLogHasNoAddresses(t *testing.T) {
	before := slog.Default()
	defer slog.SetDefault(before)
	var out bytes.Buffer
	SetupLog(&out)
	slog.Warn("cannot open https://user:pass@a.example/key/film.mkv?token=secret now", "url", "http://b.example:80/secret",
		"err", errors.New(`Get "HTTPS://c.example/secret/x": timeout`), "tracker", "udp://d.example:1337/secret/announce",
		"magnet", "magnet:?xt=urn:btih:secret", "hash", testHash, "film", "/link/https%3A%2F%2Ff.example%2Fsecret/film")
	slog.With("path", "nntp://name:secret@e.example").Error("failed")
	slog.Info("nobody needs this")
	text := out.String()
	for _, word := range []string{"secret", "pass", "user:", "key/", testHash, "nobody"} {
		if strings.Contains(text, word) {
			t.Errorf("%q is in the log: %s", word, text)
		}
	}
	for _, word := range []string{"a.example/…", "b.example:80/…", "c.example/…", "d.example:1337/…", "e.example/…", "timeout"} {
		if !strings.Contains(text, word) {
			t.Errorf("%q is missing in the log: %s", word, text)
		}
	}
}
