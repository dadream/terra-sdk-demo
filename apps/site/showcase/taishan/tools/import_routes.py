"""Extract the four supplied Taishan GPX lines without waypoints or activity metadata."""
import argparse
import json
from pathlib import Path
import sys

from prepare import check, distance

sys.path.insert(0, str(Path(__file__).resolve().parents[5] / 'tools'))
from showcase.gpx import read_track

ROUTES = ('hongmen', 'dongyudao', 'tianwaicun', 'taohuayu')


def extract(source, key):
    try:
        track = read_track(source)
    except ValueError as error:
        raise ValueError(f'{key}: {error}') from None
    points, duplicates = track.points, track.duplicates
    check(len(points) <= 2048, f'{key}: invalid point count')
    gaps = []
    for i in range(1, len(points)):
        d = distance(points[i-1], points[i])
        index = track.source_indices[i]
        check(d > 0, f'{key}: zero distance at point {index}')
        gaps.append((d, index))
    longest, idx = max(gaps)
    print(json.dumps(dict(id=key, inputPoints=len(points)+len(duplicates), points=len(points),
                          duplicates=duplicates, distanceMeters=round(sum(d for d, _ in gaps), 2),
                          maxGapMeters=round(longest, 2), maxGapEnd=idx,
                          over100Meters=[i for d, i in gaps if d > 100])))
    return dict(id=key, points=points)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    routes = [extract(args.directory / f'taishan-{key}-yuhuangding.gpx', key) for key in ROUTES]
    with args.output.open('x', encoding='utf-8') as output:
        json.dump(dict(schema='terra.taishan-trails.v1', routes=routes), output,
                  separators=(',', ':'), allow_nan=False)
        output.write('\n')


if __name__ == '__main__':
    main()
