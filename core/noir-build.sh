# noir-build.sh: builds the core for the web UI from this source, with the Rust that is installed.
# The files come out in target/noir-web, laid out like the package @stremio/stremio-core-web, so the web UI
# takes either of the two (CORE_DIR in its webpack.config.js). Nothing is downloaded but what Cargo.lock names.
set -e
cd "$(dirname "$0")"
# Their file asks for Rust 1.95, and a newer stable builds it too.
export RUSTUP_TOOLCHAIN=stable
BINDGEN="${WASM_BINDGEN:-wasm-bindgen}"
# The tool has to be the version of the library in Cargo.lock.
grep -A1 '^name = "wasm-bindgen"$' Cargo.lock | grep -q "\"$("$BINDGEN" --version | cut -d' ' -f2)\"" || { echo "wasm-bindgen is not the version of Cargo.lock"; exit 1; }
cargo build --target wasm32-unknown-unknown --release -p stremio-core-web --locked
# The names of the functions are more than half of the file, and only a debugger reads them.
"$BINDGEN" --target web --no-typescript --remove-name-section --out-dir target/noir-web target/wasm32-unknown-unknown/release/stremio_core_web.wasm
cp stremio-core-web/src/bridge.js stremio-core-web/src/worker.js target/noir-web/
ls -la target/noir-web
