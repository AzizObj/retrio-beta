package storage

import (
	"errors"
	"io/fs"
	"sync"
	"time"

	"github.com/anacrolix/torrent/metainfo"
)

// How long complete pieces gather before the disk has to have them.
const checkpointInterval = time.Second

type fileCheckpointTarget struct {
	primary  string
	fallback string
	length   int64
}

// torrentCheckpointBuffer notes complete pieces for good once the disk has them. A flush can take seconds.
// So it happens in the background: who completes a piece has more to check, and a viewer may wait for it.
type torrentCheckpointBuffer struct {
	t            *fileTorrentImpl
	checkpointer PieceCompletionCheckpointer

	// Held during a checkpoint. Acquired before mu.
	running sync.Mutex

	mu sync.Mutex

	pendingPieces map[metainfo.PieceKey]struct{}
	pendingFiles  map[string]fileCheckpointTarget
	next          *time.Timer // Nil if no checkpoint is due.
	closed        bool
}

func newTorrentCheckpointBuffer(
	t *fileTorrentImpl,
	checkpointer PieceCompletionCheckpointer,
) *torrentCheckpointBuffer {
	return &torrentCheckpointBuffer{
		t:             t,
		checkpointer:  checkpointer,
		pendingPieces: make(map[metainfo.PieceKey]struct{}),
		pendingFiles:  make(map[string]fileCheckpointTarget),
	}
}

func (me *torrentCheckpointBuffer) queuePiece(key metainfo.PieceKey, targets []fileCheckpointTarget) {
	me.mu.Lock()
	defer me.mu.Unlock()
	me.pendingPieces[key] = struct{}{}
	for _, target := range targets {
		me.pendingFiles[target.primary] = target
	}
	me.scheduleLocked()
}

func (me *torrentCheckpointBuffer) scheduleLocked() {
	if me.next == nil && !me.closed {
		me.next = time.AfterFunc(checkpointInterval, me.runNext)
	}
}

func (me *torrentCheckpointBuffer) runNext() {
	me.running.Lock()
	defer me.running.Unlock()
	me.mu.Lock()
	closed := me.closed
	me.mu.Unlock()
	if closed {
		return
	}
	err := me.checkpoint()
	if err != nil {
		me.t.logger().Warn("error checkpointing completed pieces", "err", err)
	}
	me.mu.Lock()
	defer me.mu.Unlock()
	me.next = nil
	if err == nil && len(me.pendingPieces) != 0 {
		me.scheduleLocked() // After an error the next piece tries again.
	}
}

func (me *torrentCheckpointBuffer) checkpoint() error {
	keys, targets := me.takePending()
	if len(keys) == 0 {
		return nil
	}

	if tracker, ok := me.checkpointer.(interface{ BeginFlush([]metainfo.PieceKey) }); ok {
		tracker.BeginFlush(keys)
	}
	for _, target := range targets {
		if err := me.flushTarget(target); err != nil {
			me.restorePending(keys, targets)
			return err
		}
	}
	if err := me.checkpointer.Checkpoint(keys); err != nil {
		me.restorePending(keys, targets)
		return err
	}
	return nil
}

func (me *torrentCheckpointBuffer) close() error {
	me.mu.Lock()
	me.closed = true
	if me.next != nil {
		me.next.Stop()
	}
	me.mu.Unlock()
	me.running.Lock()
	defer me.running.Unlock()
	return me.checkpoint()
}

func (me *torrentCheckpointBuffer) flushTarget(target fileCheckpointTarget) error {
	err := me.t.io.flush(target.primary, 0, target.length)
	if err == nil {
		return nil
	}
	if target.fallback != "" && errors.Is(err, fs.ErrNotExist) {
		return me.t.io.flush(target.fallback, 0, target.length)
	}
	return err
}

func (me *torrentCheckpointBuffer) takePending() ([]metainfo.PieceKey, []fileCheckpointTarget) {
	me.mu.Lock()
	defer me.mu.Unlock()
	if len(me.pendingPieces) == 0 {
		return nil, nil
	}
	keys := make([]metainfo.PieceKey, 0, len(me.pendingPieces))
	for key := range me.pendingPieces {
		keys = append(keys, key)
	}
	targets := make([]fileCheckpointTarget, 0, len(me.pendingFiles))
	for _, target := range me.pendingFiles {
		targets = append(targets, target)
	}
	clear(me.pendingPieces)
	clear(me.pendingFiles)
	return keys, targets
}

func (me *torrentCheckpointBuffer) restorePending(
	keys []metainfo.PieceKey,
	targets []fileCheckpointTarget,
) {
	me.mu.Lock()
	defer me.mu.Unlock()
	for _, key := range keys {
		me.pendingPieces[key] = struct{}{}
	}
	for _, target := range targets {
		me.pendingFiles[target.primary] = target
	}
}
