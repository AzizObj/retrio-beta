package engine

import (
	"io/fs"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var getCompressedFileSize = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetCompressedFileSizeW")

// allocatedSize reports the bytes a file really occupies on disk. The film of a torrent has its full
// length from the start and is filled in piece by piece (see markSparse in the storage of the torrent
// library), so its length says nothing about the cache.
func allocatedSize(path string, info fs.FileInfo) int64 {
	if len(path) >= 248 || !filepath.IsAbs(path) {
		abs, err := filepath.Abs(path)
		if err != nil {
			return info.Size()
		}
		path = abs
		switch {
		case strings.HasPrefix(path, `\\?\`), strings.HasPrefix(path, `\\.\`):
		case strings.HasPrefix(path, `\\`):
			path = `\\?\UNC\` + path[2:]
		default:
			path = `\\?\` + path
		}
	}
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return info.Size()
	}
	var high uint32
	low, _, err := getCompressedFileSize.Call(uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(&high)))
	if uint32(low) == windows.INVALID_FILE_ATTRIBUTES && err != syscall.Errno(0) {
		return info.Size()
	}
	return min(int64(high)<<32|int64(uint32(low)), info.Size())
}

// diskSpace returns how many bytes the user can still write to the disk with dir, and its whole size.
func diskSpace(dir string) (free, size int64, err error) {
	name, err := windows.UTF16PtrFromString(dir)
	if err != nil {
		return 0, 0, err
	}
	var left, all uint64
	if err := windows.GetDiskFreeSpaceEx(name, &left, &all, nil); err != nil {
		return 0, 0, err
	}
	return int64(min(left, 1<<62)), int64(min(all, 1<<62)), nil
}
