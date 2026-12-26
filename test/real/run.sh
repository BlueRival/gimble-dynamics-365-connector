#!/bin/sh
# Installs the packed package into an empty project beside its core from npm, and loads it with import and require.
# Usage: sh test/real/run.sh <package.tgz>
set -eu
tarball="$PWD/$1"
core="$(node -p "require('./package.json').devDependencies['@gimble/server'] || require('./package.json').peerDependencies['@gimble/server']")"
folder="$(mktemp -d)"
trap 'rm -r "$folder"' EXIT
cp test/real/load.mjs test/real/load.cjs "$folder"
cd "$folder"
npm init --yes >/dev/null
npm install --ignore-scripts --no-audit --no-fund "${GIMBLE_SERVER:-@gimble/server@$core}" "$tarball"
node load.mjs
node load.cjs
