package udp

import (
	"math"
	"testing"
	"time"

	qt "github.com/go-quicktest/qt"
)

func TestTimeoutMax(t *testing.T) {
	qt.Check(t, qt.Equals(timeout(9), maxTimeout))
	qt.Check(t, qt.Equals(timeout(10), maxTimeout))
	qt.Check(t, qt.Equals(timeout(math.MaxInt32), maxTimeout))
}

func TestALostPacketIsSentAgainSoon(t *testing.T) {
	var at time.Duration
	for n, want := range []time.Duration{2, 15, 45, 105} { // All but the first are those of the protocol.
		at += timeout(n)
		qt.Check(t, qt.Equals(at, want*time.Second))
	}
}
