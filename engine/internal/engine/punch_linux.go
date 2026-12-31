package engine

import (
	"os"

	"golang.org/x/sys/unix"
)

func hollow(*os.File) error { return nil }

// punch gives a part of a file back to the disk. The file keeps its length, and has zeros there.
func punch(file *os.File, at, length int64) error {
	return unix.Fallocate(int(file.Fd()), unix.FALLOC_FL_PUNCH_HOLE|unix.FALLOC_FL_KEEP_SIZE, at, length)
}
