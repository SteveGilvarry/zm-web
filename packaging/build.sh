#!/usr/bin/env bash
#
# Build the zm-web packages: one .deb, one .rpm and one Arch package.
#
#   npm ci && npm run build
#   packaging/build.sh                    # into build/packages/
#   packaging/build.sh --version 0.0.1    # another version, to test an upgrade
#   packaging/build.sh --out DIR
#
# Needs Docker, and dist/ to be built already.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# nFPM 2.49.2, by digest: what it writes is what we sign.
NFPM=ghcr.io/goreleaser/nfpm@sha256:e99e1949b642d2062086ad5d26e83259ff063ee5e05d7dfec2d031af6d3e9c61

version="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json | head -1)"
out=build/packages
while [[ $# -gt 0 ]]; do
  case "$1" in
    --version) version="$2"; shift 2 ;;
    --out) out="$2"; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

[[ -f dist/index.html ]] || { echo "no dist/. Run: npm run build" >&2; exit 1; }
if grep -q 'src="/assets/' dist/index.html; then :; else
  echo "dist/ was built for a sub-path (VITE_BASE). zm-api serves the site root." >&2
  exit 1
fi

www=build/packages/stage/www
rm -rf build/packages/stage
mkdir -p "$www" "$out"
cp -R dist/. "$www"
rm "$www/config.js"   # the package links it to /etc/zm-web/config.js

# zm-api does not compress the UI's files, but sends a .gz that lies next to
# one to a browser that accepts it.
find "$www/assets" -type f \( -name '*.js' -o -name '*.css' -o -name '*.svg' \) -size +1k \
  -exec gzip -9 -n -k {} +
find build/packages/stage -type d -exec chmod 0755 {} +
find build/packages/stage -type f -exec chmod 0644 {} +

# The files keep the time they were built. It becomes Last-Modified, and a date
# older than the copy in a browser's cache would leave the old page up.
rm -f "$out"/zm-web*
mkdir -p build/packages/tmp && rm -rf build/packages/tmp/*
for format in deb rpm archlinux; do
  v="$version"
  # nFPM drops the "-alpha.1" of a version from an Arch package, which would
  # make it equal to the final release. pacman sorts 1.0.0alpha.1 before 1.0.0,
  # and 1.0.0~alpha.1 after it.
  [[ $format != archlinux ]] || v="${version/-/}"
  docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":/src -w /src \
    -e VERSION="$v" \
    "$NFPM" package --config packaging/nfpm.yaml --packager "$format" --target build/packages/tmp/
done
mv build/packages/tmp/* "$out"/
rm -rf build/packages/tmp build/packages/stage
ls -l "$out"/zm-web*
