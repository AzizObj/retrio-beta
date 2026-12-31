package settings_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/sys/windows"

	"github.com/rivulet-kodi/rivulet-engine/internal/settings"
)

// Another program holds the file while the app starts. What the person had set is not lost by the next change.
func TestAHeldFileIsNotWrittenOver(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "server-settings.json")
	if err := os.WriteFile(path, []byte(`{"cacheSize":123,"btMaxConnections":77}`), 0o600); err != nil {
		t.Fatal(err)
	}
	name, _ := windows.UTF16PtrFromString(path)
	held, err := windows.CreateFile(name, windows.GENERIC_READ, 0, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	ss := settings.New(cfg(dir))
	ss.Extend(map[string]interface{}{"btMaxConnections": 5})
	if ss.Save() == nil {
		t.Error("it is written while nobody knows what is in it")
	}
	_ = windows.CloseHandle(held)
	if err := ss.Save(); err != nil {
		t.Fatal(err)
	}
	var kept map[string]interface{}
	data, _ := os.ReadFile(path)
	if json.Unmarshal(data, &kept) != nil || kept["cacheSize"] != float64(123) || kept["btMaxConnections"] != float64(5) {
		t.Errorf("it has %v and %v", kept["cacheSize"], kept["btMaxConnections"])
	}
	if ss.Get("cacheSize") != float64(123) {
		t.Errorf("the app goes on with %v", ss.Get("cacheSize"))
	}
}
