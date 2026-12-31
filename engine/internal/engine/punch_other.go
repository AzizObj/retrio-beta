//go:build !windows && !linux

package engine

import (
	"errors"
	"os"
)

func hollow(*os.File) error { return errors.ErrUnsupported }

func punch(*os.File, int64, int64) error { return errors.ErrUnsupported }
