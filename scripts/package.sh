#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
DIST_DIR="$ROOT_DIR/dist"
STAGING_DIR="$DIST_DIR/.staging"
PLUGIN_DIR="$STAGING_DIR/sprig"

for command in node zip; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "Error: required command '$command' was not found." >&2
    exit 1
  fi
done

VERSION="$(node -e "const manifest = require('./manifest.json'); if (!manifest.version) process.exit(1); process.stdout.write(manifest.version);")"
if [[ -z "$VERSION" ]]; then
  echo "Error: manifest.json does not define a plugin version." >&2
  exit 1
fi

for file in manifest.json main.js styles.css; do
  if [[ ! -s "$ROOT_DIR/$file" ]]; then
    echo "Error: required build artifact '$file' is missing or empty. Run the build first." >&2
    exit 1
  fi
done

ARCHIVE="$DIST_DIR/sprig-$VERSION.zip"
mkdir -p "$DIST_DIR"
rm -rf "$STAGING_DIR"
trap 'rm -rf "$STAGING_DIR"' EXIT
mkdir -p "$PLUGIN_DIR"

cp "$ROOT_DIR/manifest.json" "$ROOT_DIR/main.js" "$ROOT_DIR/styles.css" "$PLUGIN_DIR/"
rm -f "$ARCHIVE"
(
  cd "$STAGING_DIR"
  zip -qr "$ARCHIVE" sprig
)

echo "Created $ARCHIVE"
