package lz

import (
	"errors"
	"math/rand/v2"
	"strings"
	"testing"

	lzstring "github.com/daku10/go-lz-string"
)

func pack(t *testing.T, text string) string {
	t.Helper()
	packed, err := lzstring.CompressToEncodedURIComponent(text)
	if err != nil {
		t.Fatal(err)
	}
	return packed
}

func TestDecode(t *testing.T) {
	texts := []string{
		"", "a", "aa", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", `{"ftpUrl":"ftp://example.com/a film.mkv"}`,
		"فيلم عربي 🎬 𝄞", "\x00\xff", strings.Repeat("abcabcabd", 300),
	}
	letters := []rune("abcdef0123 {}\":,/ضصث🎬")
	for range 300 {
		text := make([]rune, rand.IntN(600))
		for i := range text {
			text[i] = letters[rand.IntN(1+rand.IntN(len(letters)))]
		}
		texts = append(texts, string(text))
	}
	for _, text := range texts {
		text = strings.ToValidUTF8(text, "?")
		packed := pack(t, text)
		if got, err := Decode(packed, 1<<20); err != nil || got != text {
			t.Fatalf("%.40q became %.40q, %v", text, got, err)
		}
		if spaces, err := Decode(strings.ReplaceAll(packed, "+", " "), 1<<20); err != nil || spaces != text {
			t.Fatalf("%.40q with spaces: %v", text, err)
		}
	}
}

func TestDecodeStopsAtTheLimit(t *testing.T) {
	packed := pack(t, strings.Repeat("a", 400_000))
	if len(packed) > 2_000 {
		t.Fatalf("the text is packed into %d characters", len(packed))
	}
	if _, err := Decode(packed, 1<<18); !errors.Is(err, ErrTooLong) {
		t.Errorf("a very long text: %v", err)
	}
	if text, err := Decode(pack(t, "12345"), 5); err != nil || text != "12345" {
		t.Errorf("exactly at the limit: %q, %v", text, err)
	}
	if _, err := Decode(pack(t, "123456"), 5); !errors.Is(err, ErrTooLong) {
		t.Errorf("one more than the limit: %v", err)
	}
}

func TestDecodeDamaged(t *testing.T) {
	packed := pack(t, `{"urls":["https://example.com/a.rar"]}`)
	for i := range len(packed) {
		if _, err := Decode(packed[:i], 1<<20); err == nil && i < len(packed)-1 {
			t.Errorf("half a text is accepted: %q", packed[:i])
		}
	}
	for range 5000 {
		damaged := []byte(packed)
		damaged[rand.IntN(len(damaged))] = alphabet[rand.IntN(len(alphabet))]
		_, _ = Decode(string(damaged), 1<<16)
	}
	if _, err := Decode("%%%", 10); err == nil {
		t.Error("characters outside the alphabet are accepted")
	}
}
