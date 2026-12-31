package media

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/rivulet-kodi/rivulet-engine/internal/types"
)

func TestDisabledHLSStartsNothing(t *testing.T) {
	bin, temp := t.TempDir(), t.TempDir()
	name, script := "ffmpeg", "#!/bin/sh\ntouch \"$0.ran\"\n"
	if runtime.GOOS == "windows" {
		name, script = "ffmpeg.cmd", "@echo off\r\necho ran > \"%~f0.ran\"\r\n"
	}
	program := filepath.Join(bin, name)
	if err := os.WriteFile(program, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	t.Setenv("TMP", temp)
	t.Setenv("TMPDIR", temp)

	config := DefaultHLSConfig()
	config.Disabled = true
	m := newHLS("http://127.0.0.1:1", config, nil)
	if _, err := m.StartHLS("a", "https://example.com/film.mkv", types.HLSSessionOptions{}); err == nil {
		t.Error("a film is transcoded")
	}
	m.CloseHLS()
	if _, err := os.Stat(program + ".ran"); err == nil {
		t.Error("ffmpeg was started")
	}
	if files, _ := os.ReadDir(temp); len(files) != 0 {
		t.Error("there are temporary files")
	}
}
