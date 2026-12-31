package noir

import (
	"bytes"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The computer goes off in the middle of a save, a disk gets old, or a guard against viruses holds a file. Whatever is in the
// folder then, the app opens, plays and can save again.
func TestStartsWithDamagedFiles(t *testing.T) {
	const hash = "0123456789abcdef0123456789abcdef01234567"
	files := map[string]string{
		"server-settings.json":             `{"cacheSize":5368709120,"btMaxConnections":55}`,
		"names.json":                       `{"router.example":["192.0.2.1"]}`,
		"dht-nodes":                        strings.Repeat("0123456789", 26),
		"films.key":                        strings.Repeat("key", 60),
		"films/0123.json":                  `{"id":238,"title":"A film"}`,
		"trakt/main.trakt":                 strings.Repeat("trakt", 60),
		"ratings.account":                  strings.Repeat("ratings", 60),
		"extractors.json":                  `{"extractors":[]}`,
		"extractors.remote.json":           `{"extractors":[]}`,
		"saved/0123456789abcdef/item.json": `{"id":"0123456789abcdef","about":{},"state":"waiting","owner":"main","link":"https://example.com/film.mkv","pictures":[],"subtitles":[]}`,
		"saved/0123456789abcdef/meta.json": `{"name":"A film"}`,
		hash + "/info":                     strings.Repeat("d4:name4:filme", 9),
		hash + "/pieces":                   strings.Repeat("\xff", 200),
		hash + "/peers":                    strings.Repeat("0123456789", 12),
	}
	for damage, change := range map[string]func(string, string) error{
		"whole":   func(path, text string) error { return os.WriteFile(path, []byte(text), 0o600) },
		"empty":   func(path, _ string) error { return os.WriteFile(path, nil, 0o600) },
		"half":    func(path, text string) error { return os.WriteFile(path, []byte(text[:len(text)/2]), 0o600) },
		"zeros":   func(path, text string) error { return os.WriteFile(path, make([]byte, len(text)), 0o600) },
		"another": func(path, _ string) error { return os.WriteFile(path, []byte(`["\u0000",1e999,{"a":null}]`), 0o600) },
		"wrong": func(path, _ string) error {
			return os.WriteFile(path, []byte(`{"cacheSize":"much","btMaxConnections":null,"appPath":7,"id":5,"state":[],"extractors":3}`), 0o600)
		},
		"huge":     func(path, _ string) error { return os.WriteFile(path, bytes.Repeat([]byte("["), 3<<20), 0o600) },
		"a folder": func(path, _ string) error { return os.Mkdir(path, 0o700) },
	} {
		t.Run(damage, func(t *testing.T) {
			data := t.TempDir()
			for name, text := range files {
				path := filepath.Join(data, filepath.FromSlash(name))
				if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
					t.Fatal(err)
				}
				if err := change(path, text); err != nil {
					t.Fatal(err)
				}
			}
			address, end := startTestIn(t, data, 0)
			for _, path := range []string{"/settings", "/films", "/trakt/main", "/ratings", "/saved/main", "/free/catalog/movie/free.json", "/" + hash + "/stats.json"} {
				if status, body := get(t, address+path, testToken); status >= 500 {
					t.Errorf("%s is answered with %d: %.200s", path, status, body)
				}
			}
			request, _ := http.NewRequest(http.MethodPost, address+"/settings", strings.NewReader(`{"cacheSize":2147483648}`))
			request.Header.Set(tokenHeader, testToken)
			request.Header.Set("Origin", testOrigin)
			request.Header.Set("Content-Type", "application/json")
			answer, err := http.DefaultClient.Do(request)
			if err != nil {
				t.Fatal(err)
			}
			answer.Body.Close()
			if answer.StatusCode != http.StatusOK && damage != "a folder" {
				t.Errorf("the settings can't be saved any more: %d", answer.StatusCode)
			}
			if err := end(); err != nil {
				t.Errorf("it ended with %v", err)
			}
		})
	}
}
