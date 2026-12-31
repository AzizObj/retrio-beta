// Package locked keeps small secrets of the person on the disk, unreadable for everybody else.
package locked

import (
	"crypto/aes"
	"crypto/cipher"
	"errors"
)

// Lock makes data on the disk unreadable for everybody else.
type Lock interface {
	Close(open []byte) (closed []byte, err error)
	Open(closed []byte) (open []byte, err error)
}

// With uses the secret of the app, which has it from the key store of the device. Without one the system locks.
// The name of the use is part of the lock, so nothing else that is locked with this secret opens here.
func With(secret []byte, use string) Lock {
	if len(secret) == 0 {
		return systemLock{[]byte(use)}
	}
	return secretLock{secret, []byte(use)}
}

// WithOld is for the one file that is older than the names of the uses: without a secret, the system locks it as it did.
func WithOld(secret []byte, use string) Lock {
	if len(secret) == 0 {
		return systemLock{}
	}
	return With(secret, use)
}

type secretLock struct{ secret, use []byte }

func (l secretLock) Close(open []byte) ([]byte, error) {
	sealed, err := l.cipher()
	if err != nil {
		return nil, err
	}
	return sealed.Seal(nil, nil, open, l.use), nil
}

func (l secretLock) Open(closed []byte) ([]byte, error) {
	sealed, err := l.cipher()
	if err != nil {
		return nil, err
	}
	return sealed.Open(nil, nil, closed, l.use)
}

func (l secretLock) cipher() (cipher.AEAD, error) {
	if len(l.secret) != 32 {
		return nil, errors.New("the secret has to be 32 bytes long")
	}
	block, err := aes.NewCipher(l.secret)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCMWithRandomNonce(block)
}
