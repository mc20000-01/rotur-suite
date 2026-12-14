#!/usr/bin/env bash
# Build every Rotur Suite AppImage (or a subset).
# Usage: bash scripts/build.sh [all|account drive notes mail beam gate] [--clean]
set -euo pipefail

cd "$(dirname "$0")/.."

APPS=(account drive notes mail beam gate photos sable authenticator originchats pounce reel forums embed devfund connect git place games gifs)
CLEAN=0
SELECTED=()

for arg in "$@"; do
  case "$arg" in
    --clean) CLEAN=1 ;;
    all) SELECTED=("${APPS[@]}") ;;
    account|drive|notes|mail|beam|gate|photos|sable|authenticator|originchats|pounce|reel|forums|embed|devfund|connect|git|place|games|gifs) SELECTED+=("$arg") ;;
    -h|--help)
      echo "Usage: bash scripts/build.sh [all|account drive notes mail beam gate] [--clean]"
      exit 0
      ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

if [ ${#SELECTED[@]} -eq 0 ]; then
  SELECTED=("${APPS[@]}")
fi

if [ "$CLEAN" -eq 1 ]; then
  echo "Cleaning dist/ and build output…"
  rm -rf dist
fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies…"
  npm install
fi

echo "Building: ${SELECTED[*]}"
for app in "${SELECTED[@]}"; do
  echo ""
  echo "==> Rotur ${app^}"
  npm run "dist:${app}"
done

echo ""
echo "Built AppImages:"
find dist -maxdepth 2 -name "*.AppImage" -type f -printf '  %p\n' | sort

mkdir -p builds
for image in $(find dist -maxdepth 2 -name "*.AppImage" -type f); do
  cp -f "$image" builds/
done
echo "Copied AppImages to $(pwd)/builds"
