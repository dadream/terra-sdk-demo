"""Review a trimmed, single-leg WGS84 GPX and prepare a fixed-revision sampling plan."""
import argparse
from bisect import bisect_left
import csv
from datetime import datetime
import hashlib
import json
from math import asin, cos, radians, sin, sqrt
from pathlib import Path
import re
from xml.etree import ElementTree

CORE = ('hongmen', 'zhongtianmen', 'kaishan', 'nantianmen', 'tianjie', 'yuhuangding')


def check(condition, message):
    if not condition:
        raise ValueError(message)


def coordinate(lon, lat):
    x, y = float(lon), float(lat)
    check(-180 <= x <= 180 and -90 <= y <= 90, 'Invalid coordinate')
    return x, y


def distance(a, b):
    dx, dy = radians(b[0]-a[0]), radians(b[1]-a[1])
    h = sin(dy/2)**2 + sin(dx/2)**2 * cos(radians(a[1])) * cos(radians(b[1]))
    return 12742000 * asin(sqrt(min(1, h)))


def track(source, report):
    root = ElementTree.fromstring(source)
    segments = root.findall('./{*}trk/{*}trkseg')
    check(len(segments) == 1, 'Expected one continuous GPX track segment. Never bridge gaps.')
    vertices = []
    previous = None
    for i, point in enumerate(segments[0].findall('./{*}trkpt')):
        xy = coordinate(point.attrib['lon'], point.attrib['lat'])
        time = point.findtext('{*}time')
        if time:
            current = datetime.fromisoformat(time.replace('Z', '+00:00'))
            check(current.tzinfo is not None and (not previous or current > previous),
                  f'Check timestamp or time zone at point {i}')
            if previous and (current-previous).total_seconds() > 60:
                report['longPauses'].append(i)
            previous = current
        ds = distance(vertices[-1], xy) if vertices else 0
        if vertices and not ds:
            report['duplicates'].append(i)
            continue
        check(ds <= 100, f'Check track gap or jump before point {i}')
        s = vertices[-1][2] + ds if vertices else 0
        vertices.append((*xy, s))
    check(2 <= len(vertices) and vertices[-1][2] <= 25000, 'Check length of the walk')
    return vertices


def project(p, a, b):
    # Short local legs. Keep the horizontal mileage of the original polyline.
    k = cos(radians(p[1]))
    dx, dy = (b[0]-a[0])*k, b[1]-a[1]
    denominator = dx*dx + dy*dy
    t = ((p[0]-a[0])*k*dx + (p[1]-a[1])*dy) / denominator if denominator else 0
    t = max(0, min(1, t))
    foot = [a[i] + (b[i]-a[i])*t for i in range(3)]
    return distance(p, foot), foot[2]


def locate(vertices, distances, s):
    j = max(1, bisect_left(distances, s))
    a, b = vertices[j-1:j+1]
    t = (s-a[2]) / (b[2]-a[2])
    return [a[i]+(b[i]-a[i])*t for i in (0, 1)]


def stations(sheet, vertices, distances, report, prepare):
    marks, batches, seen = {}, set(), set()
    for row in sheet:
        key = row['id']
        check(key and key not in seen, f'Duplicate or missing checkpoint {key}')
        seen.add(key)
        status = row['review_status']
        check(status in ('pending', 'verified', 'rejected'), f'Bad status for {key}')
        if status == 'rejected' or not (row['longitude'] or row['latitude']):
            continue
        check(row['source_crs'] == 'EPSG:4326', f'Check coordinate system for {key}')
        xy = coordinate(row['longitude'], row['latitude'])
        candidates = sorted(project(xy, a, b) for a, b in zip(vertices, vertices[1:]))
        offset, closest = candidates[0]
        other = next((p for p in candidates if abs(p[1]-closest) > 50), None)
        report['matches'][key] = dict(distance_m=closest, offset_m=offset,
            alternate=dict(distance_m=other[1], offset_m=other[0]) if other else None)
        if not prepare or key not in CORE or status != 'verified':
            continue
        check(row['batch_id'].strip() and row['evidence_id'].strip() and row['part_id'] == 'main',
              f'Missing batch, evidence or main part for {key}')
        batches.add(row['batch_id'])
        if key == CORE[0]:
            s = 0
        elif key == CORE[-1]:
            s = distances[-1]
        else:
            # The reviewer can choose an alternate branch on a switchback.
            check(row['distance_m'], f'Confirm distance_m for {key}')
            s = float(row['distance_m'])
        check(0 <= s <= distances[-1], f'Check waypoint distance at {key}')
        actual = distance(xy, locate(vertices, distances, s))
        check(actual <= 30, f'Check waypoint offset at {key}')
        report['matches'][key]['selected'] = dict(distance_m=s, offset_m=actual)
        marks[key] = s
    if prepare:
        check(len(marks) == len(CORE) and len(batches) == 1, 'Need all verified core points in one batch')
        check(all(marks[a] < marks[b] for a, b in zip(CORE, CORE[1:])), 'Check station order')
    return [dict(id=key, s=marks[key], partId='main') for key in CORE if key in marks]


def simplify(vertices, distances, anchors):
    # Bound the deviation at the original mileage, including on backtracks
    # that would disappear if we measured only distance to the straight line.
    def error(point):
        t = (point[2]-lo)/(hi-lo)
        foot = [a[i]+(b[i]-a[i])*t for i in (0, 1)]
        return distance(point, foot), point[2]

    keep = set(anchors)
    stack = list(zip(anchors, anchors[1:]))
    while stack:
        lo, hi = stack.pop()
        a = locate(vertices, distances, lo)
        b = locate(vertices, distances, hi)
        i, j = bisect_left(distances, lo), bisect_left(distances, hi)
        deviation, split = max(map(error, vertices[i:j]), default=(0, lo))
        if deviation > 2 and lo < split < hi:
            keep.add(split)
            stack.extend(((lo, split), (split, hi)))
    check(len(keep) <= 2048, 'Too many display vertices. Review track noise.')
    return [[*locate(vertices, distances, s), s] for s in sorted(keep)]


def save(path, data):
    with path.open('x', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, allow_nan=False, indent=2)
        f.write('\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('gpx', type=Path)
    parser.add_argument('checkpoints', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--dataset', help='After review, prepare sample points for this GLO-90 revision')
    args = parser.parse_args()
    raw, table = args.gpx.read_bytes(), args.checkpoints.read_bytes()
    report = dict(gpxSHA256=hashlib.sha256(raw).hexdigest(), csvSHA256=hashlib.sha256(table).hexdigest(),
                  duplicates=[], longPauses=[], matches={})
    vertices = track(raw, report)
    distances = [v[2] for v in vertices]
    report.update(lengthMeters=distances[-1], cleanedCount=len(vertices))
    marks = stations(csv.DictReader(table.decode('utf-8-sig').splitlines()), vertices, distances, report, args.dataset)
    args.output.mkdir(parents=True, exist_ok=True)
    save(args.output/'review.json', report)
    if args.dataset:
        check(re.fullmatch(r'globe-[0-9a-f]{16}', args.dataset), 'Invalid dataset revision')
        line = simplify(vertices, distances, [m['s'] for m in marks])
        samples = [dict(s=s, coordinate=locate(vertices, distances, s))
                   for s in range(0, int(distances[-1])+1, 50) if s < distances[-1]]
        samples.append(dict(s=distances[-1], coordinate=vertices[-1][:2]))
        save(args.output/'plan.json', dict(dataset=args.dataset, vertices=line, stations=marks, samples=samples))


if __name__ == '__main__':
    main()
