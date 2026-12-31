//go:build !windows

package locked

import "errors"

var errNoLock = errors.New("this system has no lock, and the app gave no secret")

// systemLock takes nothing here: a key that anybody can read on the disk is worse than one that is asked for again.
type systemLock struct{ use []byte }

func (systemLock) Close([]byte) ([]byte, error) { return nil, errNoLock }
func (systemLock) Open([]byte) ([]byte, error)  { return nil, errNoLock }
