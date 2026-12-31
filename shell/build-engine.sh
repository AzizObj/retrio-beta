#!/bin/sh
# Builds our own streaming server. make-app.sh takes it along.
set -e
cd "$(dirname "$0")/.."
mkdir -p shell/target/release
KEYS=keys
# The keys for whoever has none. They are in files outside of Git, or in these variables, and are not printed, also when the
# shell was told to print each command. The engine leaves out a key that does not look like one, so the build stops at it.
set +x
key() {
    KEY="$(printf %s "${1:-$(cat "$KEYS/$2.txt" 2> /dev/null || true)}" | tr -d '[:space:]')"
    case "$KEY" in
        "") echo "No $3 key for everybody: $4" >&2 ;;
        *) printf %s "$KEY" | grep -Eqx "$5" || { echo "What is given as the $3 key does not look like one." >&2; return 1; }
            echo "With a $3 key for everybody." >&2 ;;
    esac
    printf %s "$KEY"
}
FILMS="$(key "$RETRIO_TMDB_KEY" tmdb TMDB "each person will need one of their own." '[0-9a-f]{32}|[A-Za-z0-9_-]{10,}(\.[A-Za-z0-9_-]{10,}){2}')"
SCORES="$(key "$RETRIO_MDBLIST_KEY" mdblist MDBList "each person brings their own to see scores." '[A-Za-z0-9]{16,64}')"
PARTS=github.com/rivulet-kodi/rivulet-engine/internal
FLAGS="-s -w -X $PARTS/films.builtInKey=$FILMS -X $PARTS/ratings.builtInKey=$SCORES"
CGO_ENABLED=0 GOFLAGS=-mod=readonly go -C engine build -trimpath -ldflags "$FLAGS" -o "$(pwd -W 2>/dev/null || pwd)/shell/target/release/noir-engine.exe" ./cmd/noir-engine
