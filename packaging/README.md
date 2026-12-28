# Packages

zm-web is static files, so one `.deb`, one `.rpm` and one Arch package cover
every distro and CPU. What they install and how to use them is in
[Option D of the deployment guide](../docs/DEPLOYMENT.md#option-d-the-package-served-by-zm-api).

| File | What it is |
|---|---|
| `nfpm.yaml` | What goes in the packages, for all three formats ([nFPM](https://nfpm.goreleaser.com)) |
| `zm-api-web.conf` | The systemd drop-in that has zm-api serve the UI |
| `scripts/` | Run by the package manager. One set for all three formats |
| `build.sh` | Builds the packages from `dist/` |
| `test.sh`, `test/guest.sh` | Installs, upgrades and removes them on a real distro |

## Build and test

You need Docker, and `gh` to fetch zm-api.

```bash
npm ci && npm run build
packaging/build.sh                                    # build/packages/
packaging/build.sh --version 0.0.1 --out build/previous   # to upgrade from
packaging/test.sh debian-13                           # about a minute
```

The test host is a container running systemd. It, its database and the layout of
a ZoneMinder install come from zm-api's own packaging test, taken from the
zm-api release named in `test.sh`. The zm-api package is that release's, too.
Move it on when zm-api makes a release.

zm-api has arm64 packages for Debian and Ubuntu only, so on an Apple silicon Mac
the others need CI.

## Versions

The version comes from `package.json`. A pre-release such as `1.0.0-alpha.1`
becomes `1.0.0~alpha.1` in the deb and rpm and `1.0.0alpha.1` for Arch, where
pacman would sort the `~` form after the final release.

## Add a distro

Once zm-api ships a package for it, add a line to the matrix in
`.github/workflows/packaging.yml`, a file name pattern to `test.sh`, and a row
to the table in the deployment guide.

## Release

Push a tag (see `.github/workflows/release.yml`). Nothing is published unless the
packages pass on every distro. Run the workflow by hand for a rehearsal, which
stops before publishing.
