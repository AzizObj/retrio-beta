package torrent

import (
	"context"
	"time"
)

// Most peers take TCP and uTP, and over uTP the first piece needs several times as long. So uTP is only
// for those who haven't answered to TCP after this time, which nine of ten have.
const tcpHeadStart = 500 * time.Millisecond

type dialPool struct {
	resCh chan DialResult
	addr  string
	left  int
	won   chan struct{} // Closed with the first connection. Can be nil without addAfter.
}

func (me *dialPool) getFirst() (res DialResult) {
	for me.left > 0 && res.Conn == nil {
		res = <-me.resCh
		me.left--
	}
	if res.Conn != nil && me.won != nil {
		close(me.won)
		me.won = nil
	}
	return
}

func (me *dialPool) add(ctx context.Context, dialer Dialer) {
	me.left++
	go func() {
		me.resCh <- DialResult{
			dialFromSocket(ctx, dialer, me.addr),
			dialer,
		}
	}()
}

// addAfter dials only if nobody else is connected when the time is over.
func (me *dialPool) addAfter(ctx context.Context, dialer Dialer, wait time.Duration) {
	me.left++
	won := me.won
	go func() {
		result := DialResult{Dialer: dialer}
		select {
		case <-time.After(wait):
			result.Conn = dialFromSocket(ctx, dialer, me.addr)
		case <-won:
		case <-ctx.Done():
		}
		me.resCh <- result
	}()
}

func (me *dialPool) startDrainer() {
	go me.drainAndCloseRemainingDials()
}

func (me *dialPool) drainAndCloseRemainingDials() {
	for me.left > 0 {
		conn := (<-me.resCh).Conn
		me.left--
		if conn != nil {
			conn.Close()
		}
	}
}
