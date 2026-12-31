package main

import (
	"os"
	"strings"
	"testing"
)

func TestRunNeedsSettings(t *testing.T) {
	for name, input := range map[string]string{
		"nothing":            "",
		"half a line":        "{}",
		"no settings":        "{}\n",
		"no JSON":            "token\n",
		"an unknown setting": `{"token":"` + strings.Repeat("0", 64) + `","origin":"https://a.b","port":0,"open":true}` + "\n",
		"a line without end": strings.Repeat(" ", longestConfig+1),
	} {
		if err := run(strings.NewReader(input)); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
}

func TestForgetSwitches(t *testing.T) {
	names := []string{"RIVULET_FTP_ALLOW_PRIVATE", "rivulet_archive_local_root", "LOCAL_FILES_DIR"}
	for _, name := range names {
		t.Setenv(name, "1")
	}
	t.Setenv("NOIR_TEST", "1")
	forgetSwitches()
	for _, name := range names {
		if _, ok := os.LookupEnv(name); ok && (name == strings.ToUpper(name) || os.PathSeparator == '\\') {
			t.Error(name, "is still set")
		}
	}
	if os.Getenv("NOIR_TEST") != "1" {
		t.Error("another variable is gone")
	}
}
