"""Read one GPX track segment without waypoints, times or activity metadata."""
from math import isfinite
from typing import NamedTuple
from xml.etree import ElementTree


class Track(NamedTuple):
    points: list[list[float]]
    source_indices: list[int]
    duplicates: list[int]


def read_track(source):
    """Return [lon, lat, elevation] rows and one-based kept and dropped point numbers."""
    segments = ElementTree.parse(source).findall('./{*}trk/{*}trkseg')
    if len(segments) != 1:
        raise ValueError('Expected one GPX track segment')
    points, indices, duplicates = [], [], []
    for i, node in enumerate(segments[0].findall('{*}trkpt'), start=1):
        try:
            lon, lat = float(node.get('lon')), float(node.get('lat'))
            height = float(node.findtext('{*}ele'))
        except (TypeError, ValueError):
            raise ValueError(f'Invalid GPX coordinate or elevation at point {i}') from None
        if not (-180 <= lon <= 180 and -90 <= lat <= 90 and isfinite(height)):
            raise ValueError(f'Invalid GPX coordinate or elevation at point {i}')
        if points and points[-1][:2] == [lon, lat]:
            if points[-1][2] != height:
                raise ValueError(f'Conflicting GPX elevations at point {i}')
            duplicates.append(i)
            continue
        points.append([lon, lat, height])
        indices.append(i)
    if len(points) < 2:
        raise ValueError('Expected at least two distinct GPX track points')
    return Track(points, indices, duplicates)
