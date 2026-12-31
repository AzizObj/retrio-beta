// Package noir runs the streaming engine for Stremio Noir.
//
// The engine can do much more than the app needs, and its own program opens most of it by environment
// variables. Here every setting is fixed. Only the app gets in (gate.go), addresses stay out of the log
// (log.go), and BitTorrent waits for the first torrent (lazy.go).
package noir

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime/debug"
	"sync"
	"time"

	"github.com/rivulet-kodi/rivulet-engine/internal/api"
	"github.com/rivulet-kodi/rivulet-engine/internal/engine"
	"github.com/rivulet-kodi/rivulet-engine/internal/films"
	"github.com/rivulet-kodi/rivulet-engine/internal/free"
	"github.com/rivulet-kodi/rivulet-engine/internal/ftpstream"
	"github.com/rivulet-kodi/rivulet-engine/internal/link"
	"github.com/rivulet-kodi/rivulet-engine/internal/media"
	"github.com/rivulet-kodi/rivulet-engine/internal/ratings"
	"github.com/rivulet-kodi/rivulet-engine/internal/saved"
	"github.com/rivulet-kodi/rivulet-engine/internal/settings"
	"github.com/rivulet-kodi/rivulet-engine/internal/trakt"
	"github.com/rivulet-kodi/rivulet-engine/internal/types"
	"github.com/rivulet-kodi/rivulet-engine/internal/unpack"
)

const (
	// The version of Stremio's server whose features the page expects.
	serverVersion = "4.21.0"
	minTokenSize  = 32
	// How long requests may go on when the engine ends.
	shutdownTime = 2 * time.Second
	// How long a torrent stays connected after the last request for it.
	idleTime = 5 * time.Minute
	// How long to wait for the list of files of a magnet link.
	metadataTime = 90 * time.Second
	// With less a torrent can't hold two pieces of the biggest films, and a film not what its readers want next.
	leastMemory = 64 << 20
	secretSize  = 32
	// What everything but the films takes: the lists, the connections and the program itself.
	otherMemory = 64 << 20
)

// Config is what the app tells the engine when it starts it.
type Config struct {
	// A secret made for this start. Every request has to bring it.
	Token string `json:"token"`
	// The page of the app. No other page gets an answer.
	Origin string `json:"origin"`
	// The folder for the settings and the cache.
	Data string `json:"data"`
	// The port to use. If another program has it, the engine takes a free one.
	Port int `json:"port"`
	// How many bytes of a film may be in memory. Zero is for a computer, a small device says less.
	Memory int64 `json:"memory"`
	// What the app has from the key store of the device, to lock the keys on the disk with. Without it Windows locks
	// them, and other systems keep none.
	Secret []byte `json:"secret"`

	alone bool // For tests, see types.Config.
}

func (c Config) check() error {
	if len(c.Token) < minTokenSize {
		return fmt.Errorf("the token needs at least %d characters", minTokenSize)
	}
	origin, err := url.Parse(c.Origin)
	if err != nil || origin.Host == "" || origin.Scheme+"://"+origin.Host != c.Origin ||
		origin.Scheme != "http" && origin.Scheme != "https" {
		return errors.New("the origin has to look like https://example.com")
	}
	if !filepath.IsAbs(c.Data) {
		return errors.New("the data folder needs its whole path")
	}
	if c.Port < 0 || c.Port > 65535 {
		return errors.New("there is no such port")
	}
	if c.Memory != 0 && c.Memory < leastMemory {
		return fmt.Errorf("a film needs at least %d bytes of memory", leastMemory)
	}
	if len(c.Secret) != 0 && len(c.Secret) != secretSize {
		return fmt.Errorf("the secret has to be %d bytes long", secretSize)
	}
	return nil
}

// saveMemory makes Go clean up earlier on a small device. Otherwise it waits until there is twice as much as in use.
func (c Config) saveMemory() (end func()) {
	if c.Memory == 0 || c.Memory > (math.MaxInt64-otherMemory)/2 {
		return func() {}
	}
	before := debug.SetMemoryLimit(2*c.Memory + otherMemory)
	return func() { debug.SetMemoryLimit(before) }
}

func (c Config) engine(port int) types.Config {
	return types.Config{
		HTTPPort:           port,
		PublicURL:          fmt.Sprintf("http://127.0.0.1:%d", port),
		AppPath:            c.Data,
		CacheRoot:          c.Data,
		Version:            serverVersion,
		AllowedOrigins:     []string{c.Origin},
		BTEncryption:       "prefer",
		OnlyPublic:         onlyPublic,
		ProxyAllowPrivate:  !onlyPublic,
		DialOnly:           true,
		Alone:              c.alone || !onlyPublic,
		DisableTrackers:    c.alone,
		DisableWebtorrent:  true,
		IdleTimeout:        idleTime,
		CreateMetadataWait: metadataTime,
	}
}

// Run serves the app until ctx ends. It calls ready with the address as soon as requests are answered.
func Run(ctx context.Context, config Config, ready func(address string)) error {
	if err := config.check(); err != nil {
		return err
	}
	if err := os.MkdirAll(config.Data, 0o700); err != nil {
		return err
	}
	listener, err := listen(config.Port)
	if err != nil {
		return err
	}
	defer listener.Close()
	address := "http://" + listener.Addr().String()
	engineConfig := config.engine(listener.Addr().(*net.TCPAddr).Port)

	store := settings.New(engineConfig)
	defer config.saveMemory()()
	engines := newLazyEngines(engineConfig, store)
	engines.memory = config.Memory
	var tidy sync.WaitGroup
	tidy.Go(func() { engines.keepTidy(tidyTime) })
	defer tidy.Wait()
	defer engines.Close()

	hls := media.DefaultHLSConfig()
	hls.Disabled = true
	// The app asks for the hash of the film it plays, to find the subtitles made for that file.
	own := rand.Text()
	hls.HashBase, hls.HashFiles, hls.LocalToken = address, playable, own
	links := link.New(onlyPublic)
	links.Room = config.Memory
	defer links.Close()
	hls.HashLink = func(film string) string { return address + link.Path(film) }
	prober := media.New("", hls, store)
	if p, ok := prober.(interface{ CloseHLS() }); ok {
		defer p.CloseHLS()
	}

	archives := unpack.New(unpack.Config{
		Dir:        filepath.Join(config.Data, "unpacked"),
		Memory:     config.Memory,
		Room:       func() int64 { return engine.Room(config.Data) },
		OnlyPublic: onlyPublic,
	})
	defer archives.Close()

	kept := saved.New(saved.Config{
		Folder: filepath.Join(config.Data, "saved"),
		Client: link.NewClient(onlyPublic),
		Room:   func() int64 { return engine.Room(config.Data) },
		Busy:   links.PlayerWaits,
	})
	defer kept.Close()

	defer ftpstream.CloseIdleConnections()
	backend := api.New(engines, store, prober, engineConfig)
	defer backend.(interface{ Close() error }).Close()
	served := links.Before(archives.Before(backend))
	titles := films.New(config.Data, config.Secret)
	defer titles.Close()
	shared := trakt.New(trakt.App, config.Data, config.Secret, titles.Episode)
	defer shared.Close()
	scores := ratings.New(ratings.App, config.Data, config.Secret)
	defer scores.Close()
	classics, err := free.New()
	if err != nil {
		return err
	}
	routes := titlePages{engines, titles.Before(shared.Before(scores.Before(classics.Before(kept.Before(served)))))}
	return serve(ctx, listener, newGate(routes, config, own, listener.Addr()), ready)
}

// Close the connections before waiting. A viewer may have left a request half written,
// or stopped reading while we were sending a film.
func serve(ctx context.Context, listener net.Listener, handler http.Handler, ready func(string)) error {
	ctx, cancel := context.WithCancel(ctx)
	var connections sync.WaitGroup
	server := &http.Server{
		Handler:     handler,
		BaseContext: func(net.Listener) context.Context { return ftpstream.WithLifetime(ctx) },
		ConnState: func(_ net.Conn, state http.ConnState) {
			switch state {
			case http.StateNew:
				connections.Add(1)
			case http.StateClosed, http.StateHijacked:
				connections.Done()
			}
		},
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		IdleTimeout:       2 * time.Minute,
		MaxHeaderBytes:    64 << 10,
	}
	failed := make(chan error, 1)
	go func() {
		defer close(failed)
		defer func() {
			if recover() != nil {
				failed <- errors.New("server failed")
			}
		}()
		failed <- server.Serve(listener)
	}()
	defer func() {
		cancel()
		_ = server.Close()
		<-failed // Serve can no longer accept a connection.
		drained := make(chan struct{})
		go func() { connections.Wait(); close(drained) }()
		select {
		case <-drained:
		case <-time.After(shutdownTime):
		}
	}()
	ready("http://" + listener.Addr().String())
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
		return nil
	}
}
