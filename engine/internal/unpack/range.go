// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package unpack

import (
	"context"
	"net/http"
	"net/textproto"
	"strconv"
	"strings"
	"sync"
	"time"
)

func serveStored(w http.ResponseWriter, r *http.Request, it *item) {
	ctx, cancel := context.WithCancel(r.Context())
	spans := rangeSpans(r.Header.Get("Range"), it.size)
	film := &storedReader{file: join(it.parts).reader(ctx), spans: spans}
	defer func() {
		cancel()
		film.mu.Lock()
		defer film.mu.Unlock()
		_ = film.file.Close()
	}()
	http.ServeContent(storedResponse{w, film}, r, "", time.Time{}, film)
}

type storedResponse struct {
	http.ResponseWriter
	film *storedReader
}

func (w storedResponse) WriteHeader(code int) {
	w.film.mu.Lock()
	w.film.partial = code == http.StatusPartialContent
	w.film.mu.Unlock()
	w.ResponseWriter.WriteHeader(code)
}

// ServeContent still decides which ranges to serve. Use their ends to stop downloads and article lookahead.
type storedReader struct {
	mu      sync.Mutex // A multipart response reads in another goroutine.
	file    *joinedReader
	spans   []byteSpan
	partial bool
	pending bool
}

func (r *storedReader) Seek(off int64, whence int) (int64, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.pending = true
	return r.file.Seek(off, whence)
}

func (r *storedReader) Read(p []byte) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.pending {
		r.pending = false
		r.file.end = r.file.size
		if r.partial && len(r.spans) > 0 && r.file.pos == r.spans[0].start {
			r.file.end = r.spans[0].end
			r.spans = r.spans[1:]
		}
	}
	return r.file.Read(p)
}

type byteSpan struct{ start, end int64 } // end is exclusive

func rangeSpans(header string, size int64) []byteSpan {
	spec, ok := strings.CutPrefix(header, "bytes=")
	if !ok {
		return nil
	}
	var spans []byteSpan
	for raw := range strings.SplitSeq(spec, ",") {
		if raw = textproto.TrimString(raw); raw == "" {
			continue
		}
		first, last, ok := strings.Cut(raw, "-")
		if !ok {
			return nil
		}
		first, last = textproto.TrimString(first), textproto.TrimString(last)
		if first == "" {
			length, err := strconv.ParseInt(last, 10, 64)
			if err != nil || strings.HasPrefix(last, "-") {
				return nil
			}
			if length > 0 {
				spans = append(spans, byteSpan{size - min(size, length), size})
			}
			continue
		}
		start, err := strconv.ParseInt(first, 10, 64)
		if err != nil || start < 0 {
			return nil
		}
		if start >= size {
			continue
		}
		end := size - 1
		if last != "" {
			if end, err = strconv.ParseInt(last, 10, 64); err != nil || end < start {
				return nil
			}
		}
		spans = append(spans, byteSpan{start, min(end, size-1) + 1})
	}
	return spans
}
