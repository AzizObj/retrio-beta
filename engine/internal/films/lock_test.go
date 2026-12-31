package films

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"

	"github.com/rivulet-kodi/rivulet-engine/internal/locked"
)

func TestTheSecretOfTheAppLocksTheKey(t *testing.T) {
	path := filepath.Join(t.TempDir(), "films.key")
	secret, another := bytes.Repeat([]byte{1}, 32), bytes.Repeat([]byte{2}, 32)
	if err := openKey(path, locked.With(secret, lockUse)).set(goodKey); err != nil {
		t.Fatal(err)
	}
	saved, err := os.ReadFile(path)
	if err != nil || bytes.Contains(saved, []byte(goodKey)) {
		t.Fatalf("anybody can read the key on the disk (%v)", err)
	}
	if got := openKey(path, locked.With(secret, lockUse)).get(); got != goodKey {
		t.Errorf("after a new start the key is %q", got)
	}
	if got := openKey(path, locked.With(another, lockUse)).get(); got != "" {
		t.Error("another secret opened it")
	}
	saved[len(saved)-1] ^= 1
	if err := os.WriteFile(path, saved, 0o600); err != nil {
		t.Fatal(err)
	}
	if got := openKey(path, locked.With(secret, lockUse)).get(); got != "" {
		t.Error("a file that somebody changed was taken")
	}
}

func TestTheSameKeyNeverLooksTheSameOnTheDisk(t *testing.T) {
	l := locked.With(bytes.Repeat([]byte{1}, 32), lockUse)
	first, err := l.Close([]byte(goodKey))
	if err != nil {
		t.Fatal(err)
	}
	if second, err := l.Close([]byte(goodKey)); err != nil || bytes.Equal(first, second) {
		t.Errorf("locked twice, it is the same (%v)", err)
	}
}

func TestAShortSecretKeepsNothing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "films.key")
	k := openKey(path, locked.With([]byte("short"), lockUse))
	if k.set(goodKey) == nil || k.get() != "" {
		t.Error("a key was taken without a real lock")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Error("something was written:", err)
	}
}
