#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if ! command -v zip >/dev/null 2>&1; then
  echo "Error: the 'zip' command is required. Install it with: sudo apt install zip" >&2
  exit 1
fi

echo "Building Sprig..."
npm run build

PLUGIN_ID="$(node -p "require('./manifest.json').id")"
PLUGIN_VERSION="$(node -p "require('./manifest.json').version")"

if [[ "$PLUGIN_ID" != "sprig" ]]; then
  echo "Error: expected plugin ID 'sprig', found '$PLUGIN_ID'." >&2
  exit 1
fi

if [[ -z "$PLUGIN_VERSION" ]]; then
  echo "Error: manifest.json does not declare a plugin version." >&2
  exit 1
fi

for file in manifest.json main.js styles.css; do
  if [[ ! -f "$ROOT_DIR/$file" ]]; then
    echo "Error: required build artifact is missing: $file" >&2
    exit 1
  fi
done

STAGING_DIR="$ROOT_DIR/dist/package"
PLUGIN_DIR="$STAGING_DIR/$PLUGIN_ID"
ARCHIVE="$ROOT_DIR/dist/$PLUGIN_ID-$PLUGIN_VERSION.zip"

rm -rf "$STAGING_DIR"
mkdir -p "$PLUGIN_DIR"

cp manifest.json main.js styles.css "$PLUGIN_DIR/"

(
  cd "$STAGING_DIR"
  zip -qr "$ARCHIVE" "$PLUGIN_ID"
)

echo
echo "Package created successfully:"
echo "$ARCHIVE"
echo
echo "Archive contents: $PLUGIN_ID/manifest.json, $PLUGIN_ID/main.js, $PLUGIN_ID/styles.css"
