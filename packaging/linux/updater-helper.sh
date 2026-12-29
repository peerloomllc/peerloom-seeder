#!/bin/bash
# Installs a PeerLoom Seeder .deb update as root. `peerloom-seeder update` has
# downloaded and checked it and starts this through sudo or pkexec, which ask
# for the password. This checks it again before `dpkg -i`: signed by PeerLoom, a
# peerloom-seeder package, and newer than the installed one.
#
# Usage: sudo /opt/peerloom-seeder/updater-helper.sh <deb> <user>
# with <deb>.sha256 and <deb>.sha256.sig beside the .deb.
set -euo pipefail
DEB="${1:-}"
TARGET_USER="${2:-}"
here=/opt/peerloom-seeder
log () { echo "[peerloom-seeder updater] $*"; }
if [ -z "$TARGET_USER" ] && [ -n "${PKEXEC_UID:-}" ]; then TARGET_USER="$(getent passwd "$PKEXEC_UID" | cut -d: -f1)"; fi
# Root-owned copies, so nothing can change between the checks and the install.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
for f in "$DEB" "$DEB.sha256" "$DEB.sha256.sig"; do
  [ -f "$f" ] || { log "no file at '$f'; nothing changed"; exit 1; }
  cp "$f" "$work/"
done
DEB="$work/$(basename "$DEB")"
"$here/node" "$here/host/server.js" verify "$DEB" || { log "nothing changed"; exit 1; }
[ "$(dpkg-deb -f "$DEB" Package)" = peerloom-seeder ] || { log "that is not a peerloom-seeder package; nothing changed"; exit 1; }
VERSION="$(dpkg-deb -f "$DEB" Version)"
dpkg --compare-versions "$VERSION" gt "$(dpkg-query -W -f '${Version}' peerloom-seeder)" || { log "$VERSION is not newer than the installed version; nothing changed"; exit 1; }
dpkg -i "$DEB" || { log "dpkg could not install $VERSION"; exit 1; }
# Last: restarting ends the service this was started from.
if [ -n "$TARGET_USER" ] && [ "$TARGET_USER" != root ]; then
  TARGET_UID="$(id -u "$TARGET_USER" 2>/dev/null || true)"
  [ -n "$TARGET_UID" ] && runuser -u "$TARGET_USER" -- env "XDG_RUNTIME_DIR=/run/user/$TARGET_UID" systemctl --user restart --no-block peerloom-seeder.service 2>/dev/null || true
fi
log "installed $VERSION"
