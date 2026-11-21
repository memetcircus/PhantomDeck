#!/bin/sh
# Builds the Marketplace package: a copy of the plugin without the manifest "URL" field
# (the repo is private until the contest) and with SDKVersion 3, which Marketplace needs for DRM.
# The plugin never reads its manifest at runtime and writes nothing inside its folder. The repo manifest is never modified.
# Output: dist/com.phantomdeck.deck.marketplace.streamDeckPlugin (a different name from the release asset).
set -eu
cd "$(dirname "$0")/.."
npm run build
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cp -R com.phantomdeck.deck.sdPlugin "$TMP/"
rm -rf "$TMP/com.phantomdeck.deck.sdPlugin/logs"
find "$TMP" -name .DS_Store -delete
node -e '
const fs = require("fs");
const p = process.argv[1];
const m = JSON.parse(fs.readFileSync(p, "utf8"));
delete m.URL;
m.SDKVersion = 3;
fs.writeFileSync(p, JSON.stringify(m, null, 2) + "\n");
' "$TMP/com.phantomdeck.deck.sdPlugin/manifest.json"
streamdeck validate "$TMP/com.phantomdeck.deck.sdPlugin" --no-update-check
mkdir -p "$TMP/out" ../../dist
streamdeck pack "$TMP/com.phantomdeck.deck.sdPlugin" --output "$TMP/out" --force --no-update-check
mv "$TMP/out/com.phantomdeck.deck.streamDeckPlugin" ../../dist/com.phantomdeck.deck.marketplace.streamDeckPlugin
echo "wrote dist/com.phantomdeck.deck.marketplace.streamDeckPlugin"
