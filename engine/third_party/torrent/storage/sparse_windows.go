package storage

import (
	"os"

	"golang.org/x/sys/windows"
)

// markSparse tells the file system that the file isn't written in order. Otherwise a piece from the
// end of a film fills everything before it with zeros, which takes a second for every few gigabytes
// while all other pieces wait. File systems without sparse files refuse, and then nothing changes.
func markSparse(f *os.File) {
	conn, err := f.SyscallConn()
	if err != nil {
		return
	}
	_ = conn.Control(func(fd uintptr) {
		var n uint32
		_ = windows.DeviceIoControl(windows.Handle(fd), windows.FSCTL_SET_SPARSE, nil, 0, nil, 0, &n, nil)
	})
}

func fileState(f *os.File) (FileState, error) {
	var info windows.ByHandleFileInformation
	conn, err := f.SyscallConn()
	if err != nil {
		return FileState{}, err
	}
	if err1 := conn.Control(func(fd uintptr) {
		err = windows.GetFileInformationByHandle(windows.Handle(fd), &info)
	}); err1 != nil {
		return FileState{}, err1
	}
	return FileState{
		Size: int64(info.FileSizeHigh)<<32 | int64(info.FileSizeLow),
		ID:   uint64(info.FileIndexHigh)<<32 | uint64(info.FileIndexLow),
	}, err
}
