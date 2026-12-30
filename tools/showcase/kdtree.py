"""Index POIs or a Tianditu V2 administrative tree for shared/kdtree.js."""
import argparse
import json
from pathlib import Path
import sys

if __package__:
    from .divisions import read_tree
else:
    from divisions import read_tree


def _center(point, i):
    if not isinstance(point, dict):
        raise ValueError(f'Expected an object at points[{i}]')
    candidates = []
    if 'center' in point:
        candidates.append(point['center'])
    if 'lon' in point or 'lat' in point:
        candidates.append([point.get('lon'), point.get('lat')])
    if 'lonlat' in point:
        try:
            candidates.append([float(s) for s in point['lonlat'].split(',')])
        except (AttributeError, ValueError):
            raise ValueError(f'Invalid lonlat at points[{i}]') from None
    if not candidates:
        raise ValueError(f'Missing coordinates at points[{i}]')
    for xy in candidates:
        if not isinstance(xy, (list, tuple)) or len(xy) != 2 or not all(
                type(v) in (float, int) and -limit <= v <= limit for v, limit in zip(xy, (180, 90))):
            raise ValueError(f'Invalid [longitude, latitude] at points[{i}]')
        if list(xy) != list(candidates[0]):
            raise ValueError(f'Conflicting coordinates at points[{i}]')
    return list(candidates[0])


def spatial_index(points, group_by=None):
    """Return one balanced tree of array offsets, or one tree per group."""
    if not isinstance(points, list):
        raise ValueError('Expected a points array')
    return _index(points, [_center(p, i) for i, p in enumerate(points)], group_by)


def _index(points, centers, group_by):
    def arrange(ids, axis=0):
        if len(ids) < 2:
            return ids
        ids.sort(key=lambda i: centers[i][axis])
        mid = len(ids) // 2
        return arrange(ids[:mid], 1-axis) + [ids[mid]] + arrange(ids[mid+1:], 1-axis)

    if group_by is None:
        return arrange(list(range(len(points))))
    if not isinstance(group_by, str) or not group_by.strip():
        raise ValueError('Expected a group field name')
    groups = {}
    for i, point in enumerate(points):
        key = point.get(group_by)
        if type(key) not in (str, int) or not str(key).strip():
            raise ValueError(f'Invalid group field {group_by} at points[{i}]')
        # JSON object keys are strings, including numeric levels from the V2 API.
        groups.setdefault(str(key), []).append(i)
    return {key: arrange(ids) for key, ids in groups.items()}


def indexed(data, group_by=None):
    """Preserve point order and metadata, adding centers, bounds and a fresh index."""
    if isinstance(data, dict) and 'points' not in data and 'data' in data:
        data = dict(source='天地图行政区划 V2', sourceCRS='EPSG:4490', points=list(read_tree(data).values()))
    if not isinstance(data, dict) or not isinstance(data.get('points'), list):
        raise ValueError('Expected an object with a points array')
    centers = [_center(p, i) for i, p in enumerate(data['points'])]
    points = [dict(p, center=xy) for p, xy in zip(data['points'], centers)]
    bounds = None
    if points:
        xs, ys = zip(*centers)
        bounds = [min(xs), min(ys), max(xs), max(ys)]
    return dict(data, points=points, bounds=bounds, index=_index(points, centers, group_by))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    parser.add_argument('output', type=Path, nargs='?', help='New JSON file (default: stdout)')
    parser.add_argument('--group-by', help='Build a separate tree per value of this field')
    args = parser.parse_args()
    try:
        data = indexed(json.loads(args.input.read_text(encoding='utf-8')), args.group_by)
        text = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',', ':')) + '\n'
        if args.output:
            with args.output.open('x', encoding='utf-8') as stream:
                stream.write(text)
        else:
            sys.stdout.write(text)
    except (OSError, ValueError) as error:
        parser.error(str(error))


if __name__ == '__main__':
    main()
