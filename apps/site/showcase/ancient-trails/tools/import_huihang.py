"""Build the public route snapshot from one GPX and reviewed Tianditu points (pyproj)."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import sys

from pyproj import Geod, Transformer

sys.path.insert(0, str(Path(__file__).resolve().parents[5] / 'tools'))
from showcase.gpx import read_track


def track(path, geod):
    vertices = read_track(path).points
    if len(vertices) > 2048:
        raise ValueError('Invalid track length')
    points = []
    distance = 0
    for lon, lat, height in vertices:
        if points:
            x, y = points[-1][:2]
            gap = geod.inv(x, y, lon, lat)[2]
            if not 0 < gap <= 300:
                raise ValueError('GPX gap')
            distance += gap
        points.append([lon, lat, height, round(distance, 2)])
    return points


def locate(points, places, geod):
    xs, ys, _, distances = zip(*points)
    west, east, south, north = min(xs), max(xs), min(ys), max(ys)
    lon, lat = (west + east) / 2, (south + north) / 2
    metric = Transformer.from_crs('EPSG:4326',
        f'+proj=aeqd +lat_0={lat} +lon_0={lon} +ellps=WGS84 +units=m', always_xy=True)
    xs, ys = metric.transform(xs, ys)
    boxes = []
    for km in range(4):
        m = km * 1000
        delta = geod.fwd(lon, lat, 90, m)[0] - lon
        boxes.append((west-delta, south if not m else geod.fwd(lon, south, 180, m)[1],
                      east+delta, north if not m else geod.fwd(lon, north, 0, m)[1]))

    for place in places:
        x, y = place['lon'], place['lat']
        extent = next((k for k, (w, s, e, n) in enumerate(boxes) if w <= x <= e and s <= y <= n), None)
        if extent is None:
            continue
        # Keep the place at its original coordinate. The projection only drives the profile.
        px, py = metric.transform(x, y)
        best = (math.inf, 0)
        for i in range(1, len(points)):
            dx, dy = xs[i] - xs[i-1], ys[i] - ys[i-1]
            u, v = px - xs[i-1], py - ys[i-1]
            t = min(1, max(0, (dx*u + dy*v) / (dx*dx + dy*dy)))
            best = min(best, (math.hypot(u-dx*t, v-dy*t),
                              distances[i-1] + t * (distances[i]-distances[i-1])))
        yield {**{key: place[key] for key in ('id', 'name', 'county', 'town', 'kind', 'lon', 'lat')},
               'box': extent, 'offset': round(best[0], 1), 's': round(best[1], 2)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('gpx', 'reviewed', 'output'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    source = json.loads(args.reviewed.read_text(encoding='utf-8'))
    geod = Geod(ellps='WGS84')
    points = track(args.gpx, geod)
    data = dict(schema='terra.huihang.v1', gpxSHA256=hashlib.sha256(args.gpx.read_bytes()).hexdigest(),
                attribution=source['source'], acquired=source['acquired'], points=points,
                places=sorted(locate(points, source['places'], geod), key=lambda p: (p['s'], p['offset'])))
    with args.output.open('x', encoding='utf-8') as stream:
        stream.write(json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main()
