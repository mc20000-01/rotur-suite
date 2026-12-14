#!/usr/bin/env bash
# Install the Rotur Suite AppImages for the current user (rofi + app menu).
# Usage: bash scripts/install.sh [--build]
set -euo pipefail

cd "$(dirname "$0")/.."

if [ "${1:-}" = "--build" ] || [ "${1:-}" = "-b" ]; then
  bash scripts/build.sh all
fi

# A running AppImage holds its file open, which makes the copy fail (ETXTBSY).
for name in rotur-account rotur-drive rotur-notes rotur-mail rotur-beam rotur-gate; do
  pkill -f "${name}.AppImage" 2>/dev/null || true
done
sleep 1

node scripts/install.mjs

echo ""
echo "Installed. Launch from rofi or the app menu."
