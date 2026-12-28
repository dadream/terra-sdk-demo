#!/usr/bin/env bash
# Run on the Lighthouse host with a validated production site as the argument.
set -euo pipefail
umask 077
source_site=${1:?supply staged site}
root=${TERRAIN_ROOT:?supply regional data directory}
here=$(cd "$(dirname "$0")" && pwd)
config=/opt/terra/deploy/Caddyfile
edge=terra-edge-1
target=$(sudo -n docker inspect "$edge" --format '{{range .Mounts}}{{if eq .Destination "/srv/site"}}{{.Source}}{{end}}{{end}}')
[[ $target =~ ^/srv/terra/gateways/tgw-[a-f0-9]+/site$ ]]
test -s "$source_site/demo/terrain/index.html"
test -z "$(find "$source_site" -type l -print -quit)"
cmp "$target/downloads/SHA256SUMS" "$source_site/downloads/SHA256SUMS"
backup=$(mktemp -d "$root/backups/site.XXXXXXXX")
cp -a "$target" "$backup/site"
cp "$config" "$backup/Caddyfile"
python3 "$here/install_edge.py" "$config" > "$backup/next"
sudo -n docker run --rm --network=none -v "$backup/next:/etc/caddy/Caddyfile:ro" \
  -e "TERRA_LIGHTHOUSE_IP=${EDGE_HOST:?supply edge host}" caddy:2.10.2-alpine \
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
cmp "$backup/Caddyfile" "$config"
echo "Rollback snapshot: $backup"
reload=no
restore() {
    rsync -rcp "$backup/site/" "$target/"
    if [[ $reload == yes ]]; then
        sudo -n tee "$config" < "$backup/Caddyfile" >/dev/null
        sudo -n docker restart "$edge" >/dev/null
    fi
}
trap restore ERR
if ! cmp -s "$config" "$backup/next"; then
    # The file itself is bind mounted. The existing edge has the admin API off.
    reload=yes
    sudo -n tee "$config" < "$backup/next" >/dev/null
    sudo -n docker restart "$edge" >/dev/null
    sleep 2
fi
curl -fsS --noproxy '*' --retry-all-errors --retry 3 --max-time 8 -H "Host: $EDGE_HOST" \
    http://127.0.0.1/api/terrain/v1/catalog |
    python3 -c 'import json,sys; r=json.load(sys.stdin); assert r["tiles"] and not r["secure"]'
rsync -rcp --delay-updates "$source_site/" "$target/"
for page in / /demo/terrain/ /demo/globe/ /demo/planar/; do
    curl -fsS --noproxy '*' --max-time 8 -H "Host: $EDGE_HOST" "http://127.0.0.1$page" > "$backup/check.html"
    grep -qi '<html' "$backup/check.html"
done
trap - ERR
echo "Regional terrain site active"
