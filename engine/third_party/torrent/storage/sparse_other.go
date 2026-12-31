//go:build !windows

package storage

import "os"

// markSparse does nothing: files with holes need no preparation here.
func markSparse(*os.File) {}

func fileState(f *os.File) (FileState, error) {
	fi, err := f.Stat()
	if err != nil {
		return FileState{}, err
	}
	return FileState{Size: fi.Size()}, nil
}
