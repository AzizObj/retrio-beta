#!/bin/sh
set -u
cd -- "$(dirname -- "$0")" || exit 1
export RUSTUP_TOOLCHAIN=stable
export CARGO_TARGET_DIR="$PWD/noir-core-host/target"

failed=0
step() {
    label=$1
    shift
    if "$@"; then
        printf '%s\n' "$label passed"
    else
        printf '%s\n' "$label failed"
        failed=1
    fi
}

step 'Core with Send futures' cargo check --offline --locked -p stremio-core --features env-future-send,derive
step 'Native host tests' cargo test --offline --locked --manifest-path noir-core-host/Cargo.toml

if installed=$(rustup target list --installed); then
    for target in aarch64-linux-android armv7-linux-androideabi; do
        if printf '%s\n' "$installed" | grep -Fxq "$target"; then
            step "$target host check" cargo check --offline --locked --manifest-path noir-core-host/Cargo.toml --target "$target"
        else
            printf '%s\n' "$target host check skipped (target is not installed)"
        fi
    done
else
    printf '%s\n' 'Android checks skipped (could not list installed targets)'
    failed=1
fi

exit "$failed"
