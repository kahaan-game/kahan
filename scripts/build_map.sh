#!/usr/bin/env bash
# Rebuilds docs/data/map.json from the DataMeet Census 2011 district shapefile.
# You only need this if you want to change the map itself; adding districts or stories doesn't need it.
# Needs: git, node, npm.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${WORK:-$ROOT/.mapwork}"
mkdir -p "$WORK"
cd "$WORK"
if [ ! -d maps ]; then
  git clone --depth 1 --filter=blob:none --sparse https://github.com/datameet/maps.git
  git -C maps sparse-checkout set Districts/Census_2011
fi
[ -d node_modules/mapshaper ] || npm install --no-save mapshaper@0.6
npx mapshaper -i maps/Districts/Census_2011/2011_Dist.shp \
  -each 'cx=+this.centroidX.toFixed(4), cy=+this.centroidY.toFixed(4)' \
  -simplify 4% weighted keep-shapes \
  -proj +proj=lcc +lat_1=12 +lat_2=28 +lat_0=22 +lon_0=82 +datum=WGS84 \
  -clean \
  -o format=geojson precision=10 districts_proj.json \
  -dissolve ST_NM + name=states \
  -o format=geojson states_proj.json
node "$ROOT/scripts/geojson_to_map.js" districts_proj.json states_proj.json "$ROOT/docs/data/map.json"
