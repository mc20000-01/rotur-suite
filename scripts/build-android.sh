#!/usr/bin/env bash
# Build the Rotur Suite Android apps (one debug APK per app).
# Usage: bash scripts/build-android.sh [all|account drive notes mail beam gate ...]
set -euo pipefail

cd "$(dirname "$0")/.."

APPS=(account drive notes mail beam gate photos sable authenticator originchats pounce reel forums embed devfund connect git place games gifs)
SELECTED=()

for arg in "$@"; do
  case "$arg" in
    all) SELECTED=("${APPS[@]}") ;;
    -h|--help)
      echo "Usage: bash scripts/build-android.sh [all|account drive notes mail beam gate photos sable authenticator originchats pounce reel forums embed devfund connect git place games gifs]"
      exit 0
      ;;
    account|drive|notes|mail|beam|gate|photos|sable|authenticator|originchats|pounce|reel|forums|embed|devfund|connect|git|place|games|gifs) SELECTED+=("$arg") ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

if [ ${#SELECTED[@]} -eq 0 ]; then
  SELECTED=("${APPS[@]}")
fi

if ! command -v java >/dev/null 2>&1; then
  echo "Java 17 is required to build the Android apps." >&2
  exit 1
fi
if [ -z "${ANDROID_HOME:-}" ] && [ -z "${ANDROID_SDK_ROOT:-}" ] && [ ! -f android/local.properties ]; then
  echo "Set ANDROID_HOME (or ANDROID_SDK_ROOT) to your Android SDK, or add android/local.properties." >&2
  exit 1
fi

TASKS=()
if [ ${#SELECTED[@]} -eq ${#APPS[@]} ] && [ "${SELECTED[0]}" = "${APPS[0]}" ]; then
  TASKS=(assembleDebug)
else
  for slug in "${SELECTED[@]}"; do
    cap="$(printf '%s' "${slug:0:1}" | tr '[:lower:]' '[:upper:]')${slug:1}"
    TASKS+=("assemble${cap}Debug")
  done
fi

echo "Building Android APKs: ${SELECTED[*]}"
(cd android && ./gradlew "${TASKS[@]}" --no-daemon --console=plain)

mkdir -p dist/android builds/android
for slug in "${SELECTED[@]}"; do
  apk="$(find "android/app/build/outputs/apk/${slug}" -name '*.apk' -type f | head -n 1)"
  if [ -n "$apk" ]; then
    cp -f "$apk" "dist/android/${slug}.apk"
    cp -f "$apk" "builds/android/${slug}.apk"
    echo "  dist/android/${slug}.apk"
  fi
done

echo "Done. Install an APK with: adb install -r dist/android/<app>.apk"
