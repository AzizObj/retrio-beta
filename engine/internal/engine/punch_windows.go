package engine

import (
	"os"
	"unsafe"

	"golang.org/x/sys/windows"
)

// hollow makes that a file can have holes. Without it punch would only write zeros.
func hollow(file *os.File) error {
	return control(file, windows.FSCTL_SET_SPARSE, nil)
}

// punch gives a part of a file back to the disk. The file keeps its length, and has zeros there.
func punch(file *os.File, at, length int64) error {
	span := struct{ from, to int64 }{at, at + length}
	return control(file, windows.FSCTL_SET_ZERO_DATA, unsafe.Slice((*byte)(unsafe.Pointer(&span)), unsafe.Sizeof(span)))
}

func control(file *os.File, code uint32, data []byte) error {
	conn, err := file.SyscallConn()
	if err != nil {
		return err
	}
	if err1 := conn.Control(func(fd uintptr) {
		var n uint32
		err = windows.DeviceIoControl(windows.Handle(fd), code, unsafe.SliceData(data), uint32(len(data)), nil, 0, &n, nil)
	}); err1 != nil {
		return err1
	}
	return err
}
