// SPDX-FileCopyrightText: 2026 The rivulet-engine Authors
//
// SPDX-License-Identifier: MIT

package door

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/noir"
)

func settings(t *testing.T) []byte {
	t.Helper()
	t.Cleanup(Stop)
	raw, err := json.Marshal(noir.Config{Token: strings.Repeat("a", 32), Origin: "https://app.example", Data: t.TempDir(), Memory: 64 << 20, Secret: make([]byte, 32)})
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func TestViewerReturnsAfterSeveralStops(t *testing.T) {
	raw := settings(t)
	Stop()
	t.Setenv("RIVULET_FTP_ALLOW_PRIVATE", "true")
	logger, writer, flags := slog.Default(), log.Writer(), log.Flags()
	for range 10 {
		var answer struct{ Address, Error string }
		if json.Unmarshal([]byte(StartJSON(raw)), &answer) != nil || answer.Address == "" || answer.Error != "" {
			t.Fatal("bad response", answer.Error)
		}
		if _, set := os.LookupEnv("RIVULET_FTP_ALLOW_PRIVATE"); set {
			t.Fatal("switch remains")
		}
		if _, err := Start(raw); err == nil {
			t.Fatal("started twice")
		}
		r, _ := http.NewRequest("GET", answer.Address+"/settings", nil)
		r.Header.Set("Origin", "https://app.example")
		r.Header.Set("X-Rivulet-Token", strings.Repeat("a", 32))
		resp, err := http.DefaultClient.Do(r)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != 200 {
			t.Fatal(resp.Status)
		}
		var stops sync.WaitGroup
		for range 8 {
			stops.Go(Stop)
		}
		stops.Wait()
		if Failed() != "" || os.Getenv("RIVULET_FTP_ALLOW_PRIVATE") != "true" {
			t.Fatal("unclean stop", Failed())
		}
		if slog.Default() != logger || log.Writer() != writer || log.Flags() != flags {
			t.Fatal("logger changed")
		}
	}
}

func TestAppSendsInvalidSettings(t *testing.T) {
	raw := string(settings(t))
	for _, bad := range []string{"", "null", raw + "{}", raw + strings.Repeat(" ", noir.MaxConfigSize), raw[:len(raw)-1] + `,"private-film":true}`} {
		var reply struct{ Address, Error string }
		if json.Unmarshal([]byte(StartJSON([]byte(bad))), &reply) != nil || reply.Address != "" || reply.Error == "" || strings.Contains(reply.Error, "private-film") {
			t.Fatal("bad error reply")
		}
	}
}

func TestViewerLeavesDuringStart(t *testing.T) {
	raw := settings(t)
	entered, done := make(chan struct{}), make(chan error, 1)
	go func() {
		_, err := start(raw, func(ctx context.Context, _ noir.Config, _ func(string)) error {
			close(entered)
			<-ctx.Done()
			return nil
		})
		done <- err
	}()
	<-entered
	Stop()
	if <-done == nil || Failed() != "" {
		t.Fatal("start did not cancel cleanly")
	}
}

func TestAnEngineFailureDoesNotBringDownTheApp(t *testing.T) {
	raw := settings(t)
	for _, crash := range []bool{true, false} {
		for _, early := range []bool{true, false} {
			quit := make(chan struct{})
			_, err := start(raw, func(_ context.Context, _ noir.Config, ready func(string)) error {
				if !early {
					ready("ready")
					<-quit
				}
				if crash {
					panic("private-film")
				}
				return errors.New("private-film")
			})
			if early {
				if err == nil || strings.Contains(err.Error(), "private-film") {
					t.Fatal("unsafe startup error")
				}
			} else {
				if err != nil {
					t.Fatal(err)
				}
				close(quit)
				until := time.Now().Add(time.Second)
				for Failed() == "" && time.Now().Before(until) {
					time.Sleep(time.Millisecond)
				}
				if Failed() == "" || strings.Contains(Failed(), "private-film") {
					t.Fatal("unsafe failure report")
				}
			}
		}
	}
}

func TestAppReceivesCleanWarnings(t *testing.T) {
	raw := settings(t)
	messages := make(chan string, 1)
	SetLog(func(text string) { messages <- text; panic("log failure") })
	defer SetLog(nil)
	if _, err := Start(raw); err != nil {
		t.Fatal(err)
	}
	slog.Warn("cannot read https://example.com/private-film")
	if msg := <-messages; strings.Contains(msg, "private-film") || !strings.Contains(msg, "cannot read") {
		t.Fatal("unclean warning")
	}
	Stop()
}

func TestAnEngineThatEndsLateIsNoFailureAfterwards(t *testing.T) {
	raw := settings(t)
	usual := stopLimit
	stopLimit = 10 * time.Millisecond
	defer func() { stopLimit = usual }()
	finish := make(chan struct{})
	if _, err := start(raw, func(ctx context.Context, _ noir.Config, ready func(string)) error {
		ready("ready")
		<-finish
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	late := current
	mu.Unlock()
	Stop()
	if Failed() == "" {
		t.Error("nobody hears that the engine is still there")
	}
	if _, err := Start(raw); err == nil {
		t.Error("two engines have the same folder")
	}
	close(finish)
	<-late.done
	if Failed() != "" {
		t.Errorf("the engine ended, and still %q", Failed())
	}
	if _, err := Start(raw); err != nil {
		t.Errorf("the viewer comes back: %v", err)
	}
	stopLimit = usual
	Stop()
}
