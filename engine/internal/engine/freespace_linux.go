package engine

import "syscall"

// diskSpace returns how many bytes the app can still write to the disk with dir, and its whole size. Android is a Linux too.
func diskSpace(dir string) (free, size int64, err error) {
	var disk syscall.Statfs_t
	if err := syscall.Statfs(dir, &disk); err != nil {
		return 0, 0, err
	}
	return int64(disk.Bavail) * int64(disk.Bsize), int64(disk.Blocks) * int64(disk.Bsize), nil
}
