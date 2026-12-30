"""Build the Gongga profiles and 360° terrain horizons from Copernicus GLO-90."""

import argparse
import hashlib
import json
import math
from pathlib import Path

import numpy as np
from osgeo import gdal
from scipy.ndimage import map_coordinates

RADIUS = 6_371_000
CELLS = 1200  # GLO-90 postings per degree at 30° N
BEARINGS = 7200
EYES = (30, 45, 60, 90)
LIMIT = 78_000
STEP = 45
# Pin the public GLO-90 COGs used to review this snapshot. A changed source
# requires a fresh overlay check and an updated acquisition date.
SHA256 = {
    (29, 100): 'a61ca9aff75001c7f26f0f7142c25a7204023f785fc7035f15b7dae1438b4b1f',
    (29, 101): 'e4a4af0bb3d199e873147722ac1d2af9bfdc7102415f9e8d04a2a141eae08c8b',
    (29, 102): '1d2750744119503a32ecf47d1a8b240df44f07f889839227cb7b0d4fc238d9e5',
    (30, 100): '064b76e5e7a01a701a4f70baaf8e9f631a3f078b03c40ed6e1d927593f804d0c',
    (30, 101): '6455279f86a0edfea1bc91dc8b07e0ffacb5cbe6399c5a6f055ce962dd13eab9',
    (30, 102): '4c82f297117504cbe69366f63f047854b0eeadf515b50a7ace8394dc9fd3ae7f',
}
ATTRIBUTION = (
    'Terrain produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and '
    '© Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the '
    'European Union and ESA; all rights reserved. Gaoersi © OpenStreetMap contributors.'
)

# For source links and differing published heights see docs/GONGGA_DATA.md.
# sdkHeight is the archived Terra query at the anchor. It does not replace
# the profile endpoints or the reference altitude printed on a label.
STATIONS = [
    dict(id='gaoersi', name='高尔寺山', en='Gaoersi', center=[101.4091037, 30.0447737],
         sourceId='osm:node:8276681118', sdkHeight=4402.541,
         peaks=['jiazi', 'edgar', 'leduo', 'zhongshan', 'daduo', 'gongga']),
    dict(id='yaha', name='雅哈垭口', en='Yaha Pass', center=[101.723012, 29.742338],
         sourceId='tianditu:0F1E782857B29F91', sdkHeight=4574.414,
         peaks=['leduo', 'daduo', 'gongga']),
]
PEAKS = [
    dict(id='jiazi', name='嘉子峰', en='Jiazi Peak', center=[101.88690, 29.77575],
         sourceId='peakwiki:161', altitude=6540, sdkHeight=6457.671),
    dict(id='edgar', name='爱德嘉峰', en='Mount Edgar', center=[101.91265, 29.73352],
         sourceId='peakwiki:163', altitude=6618, sdkHeight=6510.202),
    dict(id='leduo', name='勒多曼因', en='Reddomain', center=[101.83712, 29.73275],
         sourceId='peakwiki:164', altitude=6112, sdkHeight=5995.033),
    dict(id='zhongshan', name='中山峰', en='Zhongshan', center=[101.922936, 29.637789],
         sourceId='peakbagger:36898', altitude=6886, sdkHeight=6869.037),
    dict(id='daduo', name='达多曼因', en='Daddomain', center=[101.84441, 29.67409],
         sourceId='peakwiki:165', altitude=6380, sdkHeight=6315.314),
    dict(id='gongga', name='贡嘎主峰', en='Mount Gongga', center=[101.879042, 29.59478],
         sourceId='peakbagger:10600', altitude=7508.9, sdkHeight=7402.321),
]


def terrain(directory):
    """Mosaic point-sampled tiles before interpolation, including tile seams."""
    gdal.UseExceptions()
    grid = np.empty((2*CELLS, 3*CELLS), dtype=np.float32)
    for lat in (29, 30):
        for lon in (100, 101, 102):
            stem = f'Copernicus_DSM_COG_30_N{lat}_00_E{lon}_00_DEM'
            file = directory / f'{stem}.tif'
            if not file.is_file():
                file = directory / f'{lat}_{lon}.tif'
            if hashlib.sha256(file.read_bytes()).hexdigest() != SHA256[lat, lon]:
                raise ValueError(f'Unexpected GLO-90 source: {file.name}')
            dataset = gdal.Open(str(file))
            step = 1/CELLS
            expected = (lon-step/2, step, 0, lat+1+step/2, 0, -step)
            if (dataset.RasterXSize != CELLS or dataset.RasterYSize != CELLS or
                    not np.allclose(dataset.GetGeoTransform(), expected, rtol=0, atol=1e-10)):
                raise ValueError(f'Unexpected GLO-90 tile geometry: {file.name}')
            x, y = (lon-100)*CELLS, (30-lat)*CELLS
            grid[y:y+CELLS, x:x+CELLS] = dataset.GetRasterBand(1).ReadAsArray()

    def sample(x, y):
        x, y = np.broadcast_arrays(x, y)
        indices = [(31-y.ravel())*CELLS, (x.ravel()-100)*CELLS]
        values = map_coordinates(grid, indices, order=1, cval=np.nan, output=np.float64)
        if not np.all((values > 0) & (values < 9000)):
            raise ValueError('Invalid or missing terrain along a ray')
        return values.round(2).reshape(x.shape)

    return sample


def coordinates(origin, bearing, distance):
    """Great-circle destination. Bearing and arc length are in radians and metres."""
    lon, lat = np.radians(origin)
    s = distance/RADIUS
    y = np.arcsin(np.sin(lat)*np.cos(s) + np.cos(lat)*np.sin(s)*np.cos(bearing))
    x = lon + np.arctan2(np.sin(bearing)*np.sin(s)*np.cos(lat),
                         np.cos(s)-np.sin(lat)*np.sin(y))
    return np.degrees(x), np.degrees(y)


def profile(station, peak, sample):
    lon, lat = np.radians(station['center'])
    x, y = np.radians(peak['center'])
    east = np.cos(y)*np.sin(x-lon)
    north = np.cos(lat)*np.sin(y)-np.sin(lat)*np.cos(y)*np.cos(x-lon)
    up = np.sin(lat)*np.sin(y)+np.cos(lat)*np.cos(y)*np.cos(x-lon)
    distance = RADIUS*math.atan2(math.hypot(east, north), up)
    steps = np.linspace(0, distance, math.ceil(distance/90)+1)
    x, y = coordinates(station['center'], math.atan2(east, north), steps)
    points = np.column_stack((x.round(8), y.round(8), sample(x, y))).tolist()
    return dict(station=station['id'], peak=peak['id'], points=points)


def horizon(station, sample):
    # Save only the distinct winning [distance, terrain height] pairs for
    # each azimuth. The browser picks among them when the eye height changes.
    distance = np.arange(STEP, LIMIT+1, STEP)
    sine = np.sin(distance/RADIUS)
    cosine = np.cos(distance/RADIUS)
    rows = []
    for bearings in np.array_split(np.arange(BEARINGS)*2*np.pi/BEARINGS, 60):
        xy = coordinates(station['center'], bearings[:, None], distance)
        heights = sample(*xy)
        forward = (RADIUS+heights)*sine
        up = (RADIUS+heights)*cosine - (RADIUS+station['h'])
        winners = np.stack([np.argmax((up-eye)/forward, axis=1) for eye in EYES], axis=1)
        for row, indices in zip(heights, winners):
            pairs = []
            for i in sorted(set(indices)):
                pairs.extend([int(distance[i]), float(row[i])])
            rows.append(pairs)
    return rows


def snapshot(directory):
    sample = terrain(directory)

    def point(p):
        publisher, ref = p['sourceId'].split(':', 1)
        url = {
            'osm': 'https://www.openstreetmap.org/node/8276681118',
            'tianditu': 'https://lbs.tianditu.gov.cn/server/search2.html',
            'peakwiki': f'https://www.peakwiki.org/peak.php?pid={ref}',
            'peakbagger': f'https://www.peakbagger.com/peak.aspx?pid={ref}'
        }[publisher]
        result = dict(p, h=float(sample(*p['center'])), sourceUrl=url)
        if 'altitude' in p:
            result['altitudeUrl'] = ('https://www.forestry.gov.cn/c/www/lcdt/529413.jhtml'
                                     if p['id'] == 'gongga' else url)
        return result

    stations, peaks = list(map(point, STATIONS)), list(map(point, PEAKS))
    paths = [profile(a, b, sample) for a in stations for b in peaks if b['id'] in a['peaks']]
    ridges = {s['id']: horizon(s, sample) for s in stations}
    return dict(schema='terra.skyline.gongga.v1', acquired='2026-12-30',
                dataset='globe-9b03ea07f5f005f9', source='Copernicus DEM GLO-90', attribution=ATTRIBUTION,
                spacing=round(math.pi*RADIUS/180/CELLS, 2), verticalAccuracyMeters=None,
                stations=stations, peaks=peaks, paths=paths, ridges=ridges)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path, help='Folder with the six GLO-90 GeoTIFFs')
    parser.add_argument('output', type=Path, help='New JSON snapshot')
    args = parser.parse_args()
    data = snapshot(args.directory)
    with args.output.open('x', encoding='utf-8') as stream:
        json.dump(data, stream, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
        stream.write('\n')
