#!/bin/sh
# Installs the packed package as a user gets it, with the packages it needs and no development package, and loads it
# with import and require. Nothing is built, and no script of a package runs.
# Usage: sh test/real/run.sh <package.tgz>
#
# npm ci installs the versions in the lock file of the repository and checks each against its hash. The core is a
# development package here too, so the list of those is taken out first; otherwise npm would leave the core out.
set -eu
package="${1:?the packed package}"
folder="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -r "$folder"' EXIT
target="$folder/node_modules/$(node -p "require('./package.json').name")"
mkdir "$folder/packed"
tar -xzf "$package" -C "$folder/packed" --strip-components=1
cp "$folder/packed/package.json" package-lock.json test/real/load.mjs test/real/load.cjs "$folder"
cd "$folder"
npm pkg delete devDependencies
npm ci --ignore-scripts --no-audit --no-fund
# Without a name of its own, the folder would answer for the package in place of the unpacked one.
printf '{ "private": true }\n' >package.json
mkdir -p "$(dirname "$target")"
mv packed "$target"
node load.mjs
node load.cjs
