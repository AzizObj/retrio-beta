package locked

import (
	"os"
	"path/filepath"
)

// WriteWhole leaves the old file if the app goes away in the middle. What can't be asked for again has to be safe:
// then it waits for the disk, and a power cut leaves the old file, too.
func WriteWhole(path string, data []byte, isSafe bool) error {
	file, err := os.CreateTemp(filepath.Dir(path), "new-*")
	if err != nil {
		return err
	}
	if _, err = file.Write(data); err == nil && isSafe {
		err = file.Sync()
	}
	if closing := file.Close(); err == nil {
		err = closing
	}
	if err == nil {
		err = os.Rename(file.Name(), path)
	}
	if err != nil {
		_ = os.Remove(file.Name())
	}
	return err
}
