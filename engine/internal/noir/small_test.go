package noir

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"os"
	"path/filepath"
	"runtime/debug"
	"strings"
	"testing"
)

// What a device with little memory and its own key store says.
func TestASmallDeviceStartsTheEngine(t *testing.T) {
	data, before := t.TempDir(), debug.SetMemoryLimit(-1)
	config := Config{Token: testToken, Origin: testOrigin, Data: data, Memory: leastMemory, Secret: bytes.Repeat([]byte{7}, secretSize), alone: true}
	saveKey(t, data, config.Secret)
	ctx, stop := context.WithCancel(t.Context())
	err := Run(ctx, config, func(address string) {
		if limit := debug.SetMemoryLimit(-1); limit != 2*leastMemory+otherMemory {
			t.Errorf("Go may take %d bytes", limit)
		}
		// Run serves already, and it waits for this function.
		if code, body := get(t, address+"/films", testToken); code != 200 || !strings.Contains(body, `"ready":true`) {
			t.Errorf("the key that this device locked: %d %s", code, body)
		}
		stop()
	})
	if err != nil {
		t.Fatal(err)
	}
	if limit := debug.SetMemoryLimit(-1); limit != before {
		t.Errorf("the limit is still %d afterwards", limit)
	}
}

// saveKey locks a key of TMDB in the way of internal/films.
func saveKey(t *testing.T, data string, secret []byte) {
	t.Helper()
	block, err := aes.NewCipher(secret)
	if err != nil {
		t.Fatal(err)
	}
	sealed, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		t.Fatal(err)
	}
	locked := sealed.Seal(nil, nil, []byte("0123456789abcdef0123456789abcdef"), []byte("retrio films.key 1"))
	if err := os.WriteFile(filepath.Join(data, "films.key"), locked, 0o600); err != nil {
		t.Fatal(err)
	}
}
