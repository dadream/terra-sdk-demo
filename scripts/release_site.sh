#!/usr/bin/env bash
# Create a portable site using only pinned public SDK assets.
set -euo pipefail
cd "$(dirname "$0")/.."
export LC_ALL=C
if (( $# > 1 )); then
  echo 'Usage: npm run release [-- /path/to/sdk-release]' >&2
  exit 1
fi
version=$(node -p "require('./package.json').version")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
if [[ ${GITHUB_REF_TYPE:-} == tag && ${GITHUB_REF_NAME:-} != "v$version" ]]; then
  echo "Expected tag v$version" >&2
  exit 1
fi
commit=$(git rev-parse HEAD)
[[ $commit =~ ^[a-f0-9]{40}$ ]]
pins=("$PWD"/apps/releases/sdk/v*.sha256)
[[ ${#pins[@]} == 1 && -f ${pins[0]} ]] || { echo 'Expected one SDK lock file' >&2; exit 1; }
tag=$(basename "${pins[0]}" .sha256)
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
mkdir -p dist
work=$(mktemp -d "$PWD/dist/web-build.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
sdk=${1:-"$work/sdk"}
if [[ $# == 0 ]]; then
  mkdir "$sdk"
  while read -r hash name; do
    [[ $hash =~ ^[a-f0-9]{64}$ && $name =~ ^[A-Za-z0-9][A-Za-z0-9._-]+$ ]]
    curl -fsSL --proto '=https' --retry 3 --connect-timeout 15 --max-time 90 \
      "https://github.com/dadream/terra-sdk-public/releases/download/$tag/$name" -o "$sdk/$name"
  done < "${pins[0]}"
fi
(cd "$sdk" && sha256sum --check --strict "${pins[0]}")
export TERRA_SITE_DIR="$work/site" TERRA_DEMO_MODE=offline
unset TERRA_BUILDER_RELEASE_DIR TERRA_TERRAIN_DEMO TERRA_GLO90_REVISION TERRA_SRTM_REVISION \
  TERRA_BLUE_MARBLE_REVISION TERRA_BEIJING_REVISION TERRA_BEIJING_128_REVISION
node scripts/build_site.js "$sdk"
npm test
for suite in production deploy/lighthouse deploy/globe deploy/production; do
  python3 -B -m unittest discover -s "$suite" -q
done

out="$PWD/dist/web-release"
archive="terra-sdk-demo-$version-site.tar.gz"
mkdir -p "$out" "$work/release" "$work/check"
cp LICENSE "$work/"
tar --format=gnu --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
  --mode='a=r,u+w,a+X' -C "$work" -cf - LICENSE site | gzip -n -9 > "$work/release/$archive"
tar -xzf "$work/release/$archive" -C "$work/check"
diff -qr "$work/site" "$work/check/site"
TERRA_SITE_DIR="$work/check/site" node tests/site.js
cd "$work/release"
node - "$version" "$commit" "$tag" "$archive" <<'JS'
const fs = require('node:fs')
const {createHash} = require('node:crypto')
const [version, source_commit, tag, file] = process.argv.slice(2)
const site = require('../check/site/assets/release.json')
const index = require('../check/site/downloads/index.json')
if (site.deployment !== 'offline' || site.tag !== tag || index.sdk.tag !== tag ||
    !index.builder.base.startsWith('https://github.com/dadream/terra-builder/releases/download/'))
  throw Error('Expected pinned portable site')
const bytes = fs.readFileSync(file)
const manifest = {
  schema: 'terra.demo-release.v1', version: 'v' + version, source_commit,
  deployment: site.deployment, document_root: 'site/', sdk: tag, builder: index.builder.tag,
  file, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')
}
fs.writeFileSync('manifest.json', JSON.stringify(manifest, null, 2) + '\n')
JS
sha256sum "$archive" manifest.json > SHA256SUMS
sha256sum --check --strict SHA256SUMS
cp "$archive" manifest.json SHA256SUMS "$out/"
echo "Release in $out"
