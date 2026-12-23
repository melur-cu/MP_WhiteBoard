#!/usr/bin/env bash
# Builds dist/MP_WhiteBoard-v<version>.zip, ready for "Load unpacked" or the Chrome Web Store.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./extension/manifest.json').version")
mkdir -p dist
OUT="dist/MP_WhiteBoard-v${VERSION}.zip"
rm -f "$OUT"
(cd extension && zip -qr -X "../$OUT" . -x '*.DS_Store' -x '__MACOSX/*')
echo "Built $OUT ($(du -h "$OUT" | cut -f1))"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "zip=$OUT" >> "$GITHUB_OUTPUT"
  echo "version=$VERSION" >> "$GITHUB_OUTPUT"
fi
