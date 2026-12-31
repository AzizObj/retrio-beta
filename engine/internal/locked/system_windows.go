package locked

import (
	"errors"
	"unsafe"

	"golang.org/x/sys/windows"
)

// systemLock makes data readable for this Windows account only, and for the same use.
type systemLock struct{ use []byte }

func (l systemLock) Close(data []byte) ([]byte, error) {
	return protect(data, func(in, out *windows.DataBlob) error {
		return windows.CryptProtectData(in, nil, l.entropy(), 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, out)
	})
}

func (l systemLock) Open(data []byte) ([]byte, error) {
	return protect(data, func(in, out *windows.DataBlob) error {
		return windows.CryptUnprotectData(in, nil, l.entropy(), 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, out)
	})
}

func (l systemLock) entropy() *windows.DataBlob {
	if len(l.use) == 0 {
		return nil
	}
	return &windows.DataBlob{Size: uint32(len(l.use)), Data: &l.use[0]}
}

func protect(data []byte, with func(in, out *windows.DataBlob) error) ([]byte, error) {
	if len(data) == 0 {
		return nil, errors.New("nothing to protect")
	}
	in := windows.DataBlob{Size: uint32(len(data)), Data: &data[0]}
	var out windows.DataBlob
	if err := with(&in, &out); err != nil {
		return nil, err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return append([]byte(nil), unsafe.Slice(out.Data, out.Size)...), nil
}
