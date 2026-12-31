//go:build !windows && !linux

package engine

import "errors"

func diskSpace(string) (free, size int64, err error) {
	return 0, 0, errors.ErrUnsupported
}
