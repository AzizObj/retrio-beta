// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

//go:build android && cgo

package main

/*
#cgo LDFLAGS: -llog
#include <stdlib.h>
#include <android/log.h>
#include <jni.h>
static void note(const char *text) { __android_log_write(ANDROID_LOG_WARN, "noir-engine", text); }
static jsize length(JNIEnv *e, jstring s) { return (*e)->GetStringLength(e,s); }
static const jchar *chars(JNIEnv *e, jstring s) { return (*e)->GetStringChars(e,s,NULL); }
static void release(JNIEnv *e, jstring s, const jchar *p) { (*e)->ReleaseStringChars(e,s,p); }
static jstring result(JNIEnv *e, const jchar *p, jsize n) { return (*e)->NewString(e,p,n); }
*/
import "C"

import (
	"strings"
	"unicode/utf16"
	"unsafe"

	"github.com/rivulet-kodi/rivulet-engine/internal/door"
	"github.com/rivulet-kodi/rivulet-engine/internal/noir"
)

// The warnings of the engine are cleaned: no links and no keys.
func init() {
	door.SetLog(func(text string) {
		line := C.CString(text)
		defer C.free(unsafe.Pointer(line))
		C.note(line)
	})
}

func reply(env *C.JNIEnv, text string) C.jstring {
	if text == "" {
		return 0
	}
	u := utf16.Encode([]rune(text))
	return C.result(env, (*C.jchar)(unsafe.Pointer(&u[0])), C.jsize(len(u)))
}

//export Java_app_retrio_engine_Native_start
func Java_app_retrio_engine_Native_start(env *C.JNIEnv, this C.jobject, settings C.jstring) (out C.jstring) {
	defer func() {
		if recover() != nil {
			out = reply(env, `{"error":"start failed"}`)
		}
	}()
	var raw []byte
	if settings != 0 {
		n := int(C.length(env, settings))
		if n <= noir.MaxConfigSize {
			p := C.chars(env, settings)
			if p == nil {
				return 0
			} // The VM has an exception pending.
			defer C.release(env, settings, p)
			raw = []byte(string(utf16.Decode(unsafe.Slice((*uint16)(unsafe.Pointer(p)), n))))
		}
	}
	answer := door.StartJSON(raw)
	out = reply(env, answer)
	if out == 0 && strings.HasPrefix(answer, `{"address":`) {
		door.Stop()
	}
	return out
}

//export Java_app_retrio_engine_Native_stop
func Java_app_retrio_engine_Native_stop(env *C.JNIEnv, this C.jobject) {
	defer func() { _ = recover() }()
	door.Stop()
}

//export Java_app_retrio_engine_Native_failed
func Java_app_retrio_engine_Native_failed(env *C.JNIEnv, this C.jobject) C.jstring {
	defer func() { _ = recover() }()
	return reply(env, door.Failed())
}
