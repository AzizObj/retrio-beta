package udp

import (
	"time"
)

const (
	maxTimeout = 3840 * time.Second
	// The protocol asks again after 15 seconds. We do that too, but a packet can get lost any time and the
	// first peers of a film wait for this answer, so we also ask once in between.
	firstTimeout = 2 * time.Second
)

func timeout(contiguousTimeouts int) (d time.Duration) {
	switch contiguousTimeouts {
	case 0:
		return firstTimeout
	case 1:
		return 15*time.Second - firstTimeout
	}
	contiguousTimeouts--
	if contiguousTimeouts > 8 {
		contiguousTimeouts = 8
	}
	d = 15 * time.Second
	for ; contiguousTimeouts > 0; contiguousTimeouts-- {
		d *= 2
	}
	return
}
