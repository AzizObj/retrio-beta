# Retrio

[اقرأها بالعربية](README.md)

A media centre for Windows. It opens fast, plays what your own add-ons find, and puts subtitles in time by listening to the
film.

Retrio has no films of its own apart from a small shelf that is free for everybody, and it does not tell you where to find
others. What you add is up to you.

## Try it

This is an early version (0.9) for the first people who try it. You need Windows 10 (1809) or newer, 64-bit.

1. Download `RetrioSetup-0.9.0.exe` from [the releases](../../releases/latest) and open it.
2. Windows may show a blue window, because the app is not signed yet. Choose **More info**, then **Run anyway**.
3. Choose where you watch from. "Just looking" opens free films at once, with nothing to set up, and "Stremio or
   Nuvio" brings your library along.

Your library, your add-ons and the places where you stopped stay on your computer, unless you sign in with a Stremio account.
A newer version installs over this one and keeps them. What you notice goes to [the issues](../../issues).

## What is in here

| Folder | What it is | Written in |
| --- | --- | --- |
| `web` | Everything you see | TypeScript, React |
| `shell` | The window, the player (mpv), subtitle sync, intro detection, updates and the installer | Rust |
| `engine` | The streaming server on your own computer: sources, saved films, film data | Go |
| `core` | The library and the add-ons | Rust, as WebAssembly |

## Build it

You need Windows 10 or 11 (64-bit), Git Bash, Rust (stable), Go 1.27.5, Node 22 or newer with pnpm 11, `wasm-bindgen` 0.2.121
and, for the installer, Inno Setup 6.4 or newer.

```sh
rustup target add wasm32-unknown-unknown
sh core/noir-build.sh
(cd web && pnpm install --frozen-lockfile && CORE_DIR=../core/target/noir-web SERVICE_WORKER_DISABLED=true pnpm run build)
(cd shell && cargo build --release)
sh shell/build-engine.sh
sh shell/make-app.sh shell/target/app --release
ISCC shell/setup/Retrio.iss
```

A build of your own knows no films until it has a key of TMDB, which is free. Put it into `keys/tmdb.txt` before you build the
engine, or paste it into the settings of the app. Git leaves the folder `keys` out.

## Tests

```sh
(cd web && pnpm test)
(cd shell && cargo test)
(cd core && cargo test --lib)
(cd engine && go test ./internal/...)
```

## Where it comes from

Retrio began as a changed copy of other open projects, and still stands on them. They are named in [NOTICE.md](NOTICE.md).
It is not made by, connected with or approved by any of them.
