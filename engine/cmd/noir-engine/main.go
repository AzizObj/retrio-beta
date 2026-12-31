// Command noir-engine is the streaming engine of Stremio Noir. The app starts it and writes one line
// of JSON to its input, see noir.Config. When the input ends, the app is gone, and the engine ends too.
package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os"

	"github.com/rivulet-kodi/rivulet-engine/internal/noir"
)

const longestConfig = noir.MaxConfigSize

func main() {
	forgetSwitches()
	noir.SetupLog(os.Stderr)
	if err := run(os.Stdin); err != nil {
		fmt.Fprintln(os.Stderr, "The engine stopped:", err)
		os.Exit(1)
	}
}

// forgetSwitches removes the switches of Rivulet, which this engine is made from. Some open doors, and
// a variable that somebody once set for Rivulet or Stremio's server must not do that here.
func forgetSwitches() {
	noir.ForgetSwitches()
}

func run(input io.Reader) error {
	lines := bufio.NewReaderSize(input, longestConfig)
	line, err := lines.ReadSlice('\n')
	if err != nil {
		return errors.New("the app has to send its settings first")
	}
	config, err := noir.ParseConfig(line)
	if err != nil {
		return err
	}
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	go func() {
		_, _ = io.Copy(io.Discard, lines)
		stop()
	}()
	return noir.Run(ctx, config, func(address string) {
		fmt.Println("EngineFS server started at " + address)
	})
}
