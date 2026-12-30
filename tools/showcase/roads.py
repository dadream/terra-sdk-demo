"""Prepare one reviewed Showcase road snapshot. Processes files locally only."""
import argparse
import csv
import hashlib
import json
import subprocess
from pathlib import Path


STATIONS = {
    'sichuan-drive': [
        ('kangding', '康定汽车站', 'Kangding', '43EBC48D05D2083F'),
        ('zheduo', '折多山口', 'Zheduo Pass', '0AA730B2183D366C'),
        ('xinduqiao', '新都桥镇', 'Xinduqiao', '8C896BBF05FD6FA6'),
        ('yajiang', '雅江汽车站', 'Yajiang', 'BA5D24E3450F2488'),
    ],
    'cycling': [
        ('danli', '担礼桥', 'Danli Bridge', '28006420C6A7BBD5'),
        ('jiangou', '涧沟村', 'Jiangou', 'DBB21450EBDEDD72'),
        ('miaofeng', '妙峰山风景区', 'Mt Miaofeng', '67CE0E0DAF82771C'),
    ],
}


def prepare(case, csv_path, batch, paths):
    # Reject partial runs and detect an edited road or a plan from another batch.
    plan_bytes = (batch / 'plan.json').read_bytes()
    plan = json.loads(plan_bytes)
    result = json.loads((batch / 'samples.json').read_bytes())
    if result['planSHA256'] != hashlib.sha256(plan_bytes).hexdigest() or plan['sourceCRS'] != 'EPSG:4490':
        raise ValueError('Wrong sampling plan')
    if plan.get('terrain', 'glo90') != 'glo90':
        raise ValueError('Expected GLO-90')
    coordinates, legs = [], []
    for path, digest in zip(paths, plan['legSHA256'], strict=True):
        raw = path.read_bytes()
        if digest != hashlib.sha256(raw).hexdigest():
            raise ValueError('Road revision mismatch')
        road = json.loads(raw)
        if (road['kind'] != 'planned-driving' or road['sourceCRS'] != 'EPSG:4490' or
                road['source'] != '天地图驾车路线规划'):
            raise ValueError('Expected Tianditu road')
        if coordinates and coordinates[-1] != road['coordinates'][0]:
            raise ValueError('Disconnected legs')
        for pair in road['coordinates']:
            if not coordinates or pair != coordinates[-1]:
                coordinates.append(pair)
        legs.append(dict(endIndex=len(coordinates)-1, distanceKm=road['distanceKm']))
    samples = []
    for point, reading in zip(plan['samples'], result['results'], strict=True):
        if (not reading['available'] or reading['source'] != 'cbdam-query' or
                reading['status'] not in ('limited', 'ready')):
            raise ValueError('Incomplete profile')
        samples.append([round(point['distance'], 3), round(reading['heightMeters'], 2),
                        round(reading['sampleSpacingMeters'], 2)])
    with csv_path.open(encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))
    stations = []
    for sid, name, en, pid in STATIONS[case]:
        row, = [r for r in rows if r['点位ID'] == pid and r['地名'] == name and
                r['来源'] == '天地图地名搜索 V2' and r['坐标系'] == 'EPSG:4490']
        stations.append(dict(id=sid, name=name, en=en, hotPointID=pid,
                             coordinate=[float(row['经度']), float(row['纬度'])]))
    return dict(schema='terra.road.v1', id=case, date='2026-12-30', source='天地图驾车路线规划',
                sourceCRS='EPSG:4490', legs=legs, stations=stations, coordinates=coordinates,
                profile=dict(dataset=plan['dataset'], samples=samples))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('case', choices=STATIONS)
    parser.add_argument('places', type=Path)
    parser.add_argument('batch', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('legs', type=Path, nargs='+')
    args = parser.parse_args()
    data = prepare(args.case, args.places, args.batch, args.legs)
    text = json.dumps(data, separators=(',', ':'), ensure_ascii=False, allow_nan=False)
    model = Path(__file__).resolve().parents[2] / 'apps/site/showcase/shared/road-model.js'
    subprocess.run(['node', '-e', "require(process.argv[1]).load(JSON.parse(require('fs').readFileSync(0)),process.argv[2])",
                    str(model), args.case], input=text, text=True, check=True)
    with args.output.open('x', encoding='utf-8') as f:
        f.write(text+'\n')


if __name__ == '__main__':
    main()
