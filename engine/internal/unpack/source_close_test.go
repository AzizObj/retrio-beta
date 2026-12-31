// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package unpack

import (
	"context"
	"io"
	"strings"
	"testing"
)

type closingTestSource struct {
	closed bool
}

func (*closingTestSource) name() string { return "film" }

func (*closingTestSource) prepare(context.Context) (int64, error) { return 4, nil }

func (f *closingTestSource) open(context.Context, int64, int64) (io.ReadCloser, error) {
	return closingTestBody{Reader: strings.NewReader("film"), source: f}, nil
}

type closingTestBody struct {
	io.Reader
	source *closingTestSource
}

func (r closingTestBody) Close() error {
	r.source.closed = true
	return nil
}

func TestLeavingARangeClosesTheSource(t *testing.T) {
	source := &closingTestSource{}
	film := join([]part{{src: source, size: 4}})
	r, err := film.open(t.Context(), 0, 2)
	if err != nil {
		t.Fatal(err)
	}
	var b [1]byte
	_, readErr := io.ReadFull(r, b[:])
	if err := r.Close(); err != nil {
		t.Fatal(err)
	}
	if readErr != nil || b[0] != 'f' || !source.closed {
		t.Errorf("read %q, %v; source closed = %t", b, readErr, source.closed)
	}
}
