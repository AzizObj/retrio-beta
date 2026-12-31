// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

// Command libnoir-engine builds the app's Android shared library.
//
// It needs cgo, and so an NDK: CC is its clang for the system and the oldest Android that the app supports. For arm64:
//
//	CGO_ENABLED=1 GOOS=android GOARCH=arm64 CC=…/aarch64-linux-android24-clang go build -buildmode=c-shared
//	    -trimpath -tags purego_utp,nosqlite -ldflags "-s -w -checklinkname=0" -o libnoir-engine.so ./cmd/libnoir-engine
//
// tv-build.sh does it. Without the tags, cgo brings SQLite and another uTP library, in C++. Our tests don't know them,
// and a mistake in one would end the whole app.
package main

func main() {}
