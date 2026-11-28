#!/usr/bin/env bash
# Packages the extension into dist/twitch-alt-player-<version>.zip (unsigned).
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(python3 -c 'import json;print(json.load(open("manifest.json"))["version"])')
OUT="dist/twitch-alt-player-$VERSION.zip"
mkdir -p dist && rm -f "$OUT"
zip -qr -X "$OUT" manifest.json LICENSE _locales sources ./*.js ./*.css ./*.html ./*.svg ./*.wasm
echo "$OUT"
