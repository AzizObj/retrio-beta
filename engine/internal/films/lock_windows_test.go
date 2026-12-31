// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package films

import (
	"errors"
	"testing"

	"golang.org/x/sys/windows"

	"github.com/rivulet-kodi/rivulet-engine/internal/locked"
)

func TestWindowsLocksTheKeyWithoutAnAppSecret(t *testing.T) {
	l := locked.WithOld(nil, lockUse)
	sealed, err := l.Close([]byte(goodKey))
	if errors.Is(err, windows.ERROR_FILE_NOT_FOUND) {
		t.Skip("Windows key protection is unavailable in this account")
	}
	if err != nil {
		t.Fatal(err)
	}
	got, err := l.Open(sealed)
	if err != nil || string(got) != goodKey {
		t.Fatal("cannot read back the key", err)
	}
	// Older builds of the app lock without a name, and the key of the person has to open in both.
	if got, err = locked.With(nil, "").Open(sealed); err != nil || string(got) != goodKey {
		t.Error("an older build can't read the key", err)
	}
	// Everything newer opens only for its own use.
	mine, err := locked.With(nil, "one").Close([]byte(goodKey))
	if err != nil {
		t.Fatal(err)
	}
	if got, err = locked.With(nil, "one").Open(mine); err != nil || string(got) != goodKey {
		t.Error("cannot read back what has a name", err)
	}
	for _, other := range []string{"two", ""} {
		if _, err = locked.With(nil, other).Open(mine); err == nil {
			t.Errorf("%q opened it", other)
		}
	}
}
