// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package unpack

import (
	"bytes"
	"compress/gzip"
	"errors"
	"testing"
)

func TestInflatedArchiveStopsAtItsGrowthLimit(t *testing.T) {
	const packedBytes = 1024
	plain, err := gzip.NewReader(bytes.NewReader(gzipped([]byte{0, 0})))
	if err != nil {
		t.Fatal(err)
	}
	defer plain.Close()
	r := inflated{&tgz{
		plain:  plain,
		packed: &joinedReader{joined: &joined{size: packedBytes}, pos: packedBytes, end: packedBytes},
		grown:  listBudget + maxGrowth*packedBytes - 1,
	}}
	var out [1]byte
	if n, err := r.Read(out[:]); n != 1 || err != nil {
		t.Fatalf("read at the limit = %d, %v", n, err)
	}
	if n, err := r.Read(out[:]); n != 0 || !errors.Is(err, errArchive) {
		t.Fatalf("read past the limit = %d, %v", n, err)
	}
}
