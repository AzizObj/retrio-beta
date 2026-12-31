// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package noir

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"strings"
)

const MaxConfigSize = 64 << 10

// ParseConfig reads the app's settings without echoing any of them on error.
func ParseConfig(raw []byte) (Config, error) {
	var c Config
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if len(raw) > MaxConfigSize || decoder.Decode(&c) != nil || !json.Valid(raw) {
		return Config{}, errors.New("the settings of the app make no sense")
	}
	return c, c.check()
}

// ForgetSwitches keeps old Rivulet settings from opening services here.
// An embedded engine restores its host's environment when it stops.
func ForgetSwitches() func() {
	var removed []string
	for _, variable := range os.Environ() {
		name, _, _ := strings.Cut(variable, "=")
		if key := strings.ToUpper(name); strings.HasPrefix(key, "RIVULET_") || key == "LOCAL_FILES_DIR" {
			if os.Unsetenv(name) == nil {
				removed = append(removed, variable)
			}
		}
	}
	return func() {
		for _, variable := range removed {
			name, value, _ := strings.Cut(variable, "=")
			_ = os.Setenv(name, value)
		}
	}
}
