#!/usr/bin/env bash
# Local helper: serve ./out and capture the holding page at a few sizes.
# Usage: pnpm build && bash scripts/screenshots.sh [output-dir]
set -euo pipefail

out_dir="${1:-/tmp/shots}"
port=4173
chrome="${CHROME:-google-chrome}"

mkdir -p "$out_dir"
(cd out && python3 -m http.server "$port" >/dev/null 2>&1) &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
sleep 1.5

shoot() {
  local name="$1" width="$2" height="$3" path="$4"
  shift 4
  "$chrome" --headless=new --no-sandbox --disable-gpu --hide-scrollbars \
    --virtual-time-budget=4000 --window-size="$width,$height" "$@" \
    --screenshot="$out_dir/$name.png" "http://localhost:$port$path" >/dev/null 2>&1
}

shoot desktop 1440 900 /
shoot laptop 1366 768 /
shoot small-desktop 1280 800 /
shoot tablet 1024 768 /
shoot phone 390 844 /
shoot wide 1920 1080 /
shoot dark 1440 900 / --force-dark-mode
shoot not-found 1440 900 /404.html

ls -1 "$out_dir"
