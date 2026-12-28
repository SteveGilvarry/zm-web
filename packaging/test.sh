#!/usr/bin/env bash
#
# Install the zm-web package beside a released zm-api, on a host running
# systemd, and check that zm-api serves the web interface.
#
#   packaging/build.sh
#   packaging/build.sh --version 0.0.1 --out build/previous
#   packaging/test.sh debian-13
#
# The host, its database and the zm-api install come from zm-api's own
# packaging test, at the release named below. Distros: the ones that release
# has a package for (see the matrix in .github/workflows/packaging.yml).
#
#   --keep   leave the container up: docker exec -it zm-api-e2e-<distro> bash
#
# Needs Docker and gh.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

ZM_API=v3.0.0-alpha.3

distro="${1:?usage: packaging/test.sh <distro> [--keep]}"
keep="${2:-}"
case "$(docker info --format '{{.Architecture}}')" in
  aarch64 | arm64) arch=arm64 ;;
  *) arch=amd64 ;;
esac
case "$distro" in
  debian-* | ubuntu-*) want="zm-api_*_${distro}_${arch}.deb" ;;
  fedora-*) want="zm-api-[0-9]*.fc${distro#fedora-}.x86_64.rpm" ;;
  opensuse-*) want="zm-api-[0-9]*alpha[0-9].x86_64.rpm" ;;
  arch) want="zm-api-[0-9]*.pkg.tar.zst" ;;
  *) echo "unknown distro $distro" >&2; exit 2 ;;
esac

ls build/packages/zm-web* build/previous/zm-web* >/dev/null \
  || { echo "build the packages first, see the top of this file" >&2; exit 1; }

work="build/test/$ZM_API"
mkdir -p "$work/$distro"
if [[ ! -d "$work/src" ]]; then
  git clone -q --depth 1 --branch "$ZM_API" https://github.com/ZoneMinder/zm-api.git "$work/src"
fi
gh release download "$ZM_API" -R ZoneMinder/zm-api -D "$work/$distro" --skip-existing \
  -p SHA256SUMS -p "$want"
(cd "$work/$distro" && sha256sum --check --ignore-missing --strict SHA256SUMS)

name="zm-api-e2e-$distro"
if docker container inspect "$name" >/dev/null 2>&1; then
  echo "a container named $name exists already. It may be someone's zm-api test: remove it first." >&2
  exit 1
fi
cleanup() { [[ "$keep" == --keep ]] || docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT

"$work/src/packaging/e2e/run.sh" "$distro" --package "$work/$distro" \
  --no-zoneminder --stages database,layout --keep

docker exec "$name" mkdir -p /zm-web
docker cp -q build/packages "$name":/zm-web/new
docker cp -q build/previous "$name":/zm-web/old
docker cp -q packaging/test/guest.sh "$name":/zm-web/guest.sh
docker exec "$name" bash /zm-web/guest.sh || {
  echo "--- last lines of the zm-api journal"
  docker exec "$name" journalctl -u zm-api --no-pager -o short-iso | tail -n 40 | cut -c1-300
  exit 1
}
