// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package engine

import (
	"os"
	"path/filepath"

	"github.com/anacrolix/torrent/metainfo"
	infohashv2 "github.com/anacrolix/torrent/types/infohash-v2"
)

// infoFile holds the description of a torrent, beside its files. With it a film in the cache opens
// without asking other peers what it is, also when the engine ended in the middle of it.
const infoFile = "info"

// loadInfo returns nil if there is no description, or a damaged one.
func loadInfo(dir, infoHash string) []byte {
	info, err := os.ReadFile(filepath.Join(dir, infoFile))
	if err != nil {
		return nil
	}
	if metainfo.HashBytes(info).HexString() == infoHash {
		return info
	}
	hash := infohashv2.HashBytes(info)
	if hash.ToShort().HexString() == infoHash {
		return info
	}
	return nil
}

// saveInfo keeps the description of an open torrent. Without it the next start only takes longer.
func (e *engine) saveInfo() error {
	if loadInfo(e.path, e.infoHash) != nil {
		return nil
	}
	if err := os.MkdirAll(e.path, 0o700); err != nil {
		return err
	}
	path := filepath.Join(e.path, infoFile)
	err := os.WriteFile(path, e.t.Metainfo().InfoBytes, 0o600)
	if isClosed(e.t) {
		// The film can be deleted already, and nothing of it may come back.
		_ = os.Remove(path)
		_ = os.Remove(e.path)
	}
	return err
}
