#!/bin/sh
# Puts the built app and the built web UI together in one folder. Close the app first.
#
#   make-app.sh                                          the app of the owner, in app
#   make-app.sh shell/target/app --release    a fresh folder for the installer
#
# With --release it stops when a part must not be given to other people. --rehearsal makes the same folder and only names
# those parts, to try the installer on this computer.
set -e
cd "$(dirname "$0")/.."
APP="${1:-app}"
SHELL_BUILD=shell/target/release
case "$2" in
    --release | --rehearsal) FOR_OTHERS=yes ;;
    "") FOR_OTHERS="" ;;
    *) echo "I do not know $2" >&2; exit 1 ;;
esac
if [ ! -f "$SHELL_BUILD/noir-engine.exe" ]; then
    echo "Make our streaming server first: sh shell/build-engine.sh" >&2
    exit 1
fi
mkdir -p "$APP"
node shell/setup/licenses.js web "$APP/licenses.html" $2
cp shell/libmpv-2.dll shell/bin/* "$APP/"
cp "$SHELL_BUILD/noir-engine.exe" "$APP/"
if [ -n "$FOR_OTHERS" ]; then
    cp "$SHELL_BUILD/stremio-shell-ng.exe" "$APP/Retrio.exe"
else
    # The shortcuts of the owner point at the first names of these two.
    cp "$SHELL_BUILD/stremio-shell-ng.exe" "$APP/Stremio Noir.exe"
    cp shell/images/retrio.ico "$APP/noir.ico"
fi
rm -rf "$APP/webui"
cp -r web/build "$APP/webui"
rm -f "$APP"/webui/service-worker.js* "$APP"/webui/workbox-*
find "$APP/webui" -name '*.map' -delete
# Pictures for phones and stores. The desktop app never shows them.
rm -rf "$APP/webui/images/splash" "$APP/webui/screenshots"
# The streaming server of Stremio, from the versions that still had it.
rm -f "$APP/noir-server.js" "$APP/server.js" "$APP/stremio-runtime.exe"
