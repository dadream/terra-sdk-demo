"""Compare a Tianditu V2 province with the official XLSX without editing either source."""
import argparse
from collections import Counter
from datetime import datetime
import hashlib
import json
import math
from pathlib import Path
import re
import xml.etree.ElementTree as ET
from zipfile import ZipFile


def read_sheet(path, province):
    with ZipFile(path) as book:
        strings = [''.join(s.itertext()) for s in ET.fromstring(book.read('xl/sharedStrings.xml'))]
        sheet = ET.fromstring(book.read('xl/worksheets/sheet1.xml'))

    def values(row):
        for cell in row:
            value = cell.findtext('{*}v')
            yield strings[int(value)] if cell.get('t') == 's' else value

    rows = iter(sheet.findall('.//{*}row'))
    if list(values(next(rows))) != ['id', '省name', '省gb', '市name', '市gb', '县name', '县gb']:
        raise ValueError('Unexpected XLSX columns')
    records = {}
    for row in rows:
        _, pname, pgb, city, cgb, county, gb = values(row)
        if pgb != province:
            continue
        for code, item in [(pgb, (pname, '156000000', 4)), (cgb, (city, pgb, 3)), (gb, (county, cgb, 2))]:
            if records.setdefault(code, item) != item:
                raise ValueError(f'Conflicting XLSX hierarchy for {code}')
    if not records:
        raise ValueError(f'Province missing from XLSX: {province}')
    return records


def read_tree(response):
    if response['status'] != 200:
        raise ValueError('Unsuccessful Tianditu response')
    root, = response['data']['district']
    points = {}

    def visit(node, level, parent):
        gb = node['gb']
        if not re.fullmatch(r'156[0-9]{6}', gb) or gb in points:
            raise ValueError(f'Invalid or duplicate GB: {gb}')
        if node['level'] != level or node['pgb'] != parent or not node['name'] or 'boundary' in node:
            raise ValueError(f'Unexpected administrative record: {gb}')
        xy = [node['center']['lng'], node['center']['lat']]
        if not all(type(v) in (float, int) and math.isfinite(v) and 0 < v <= bound
                   for v, bound in zip(xy, (180, 90))):
            raise ValueError(f'Invalid center: {gb}')
        points[gb] = dict(gb=gb, pgb=parent, name=node['name'], level=level, center=xy)
        children = node.get('children', [])
        if not isinstance(children, list) or bool(children) != (level > 2):
            raise ValueError(f'Unexpected child depth: {gb}')
        for child in children:
            visit(child, level - 1, gb)

    visit(root, 4, '156000000')
    return points


def compare(sheet, points):
    api = {gb: (p['name'], p['pgb'], p['level']) for gb, p in points.items()}
    changes = [dict(gb=gb, excel=sheet.get(gb), api=api.get(gb))
               for gb in sorted(sheet.keys() | api.keys()) if sheet.get(gb) != api.get(gb)]
    return dict(excelCounts=Counter(r[2] for r in sheet.values()),
                apiCounts=Counter(r[2] for r in api.values()),
                identicalCounties=sum(row[2] == 2 and row == sheet.get(gb) for gb, row in api.items()),
                fields=['name', 'pgb', 'level'], differences=changes)


def spatial_index(places):
    """Implicit balanced k-d trees. IDs refer to positions in the original V2 order."""
    def arrange(ids, axis):
        if len(ids) < 2:
            return ids
        ids.sort(key=lambda i: places[i]['center'][axis])
        mid = len(ids) // 2
        return arrange(ids[:mid], 1-axis) + [ids[mid]] + arrange(ids[mid+1:], 1-axis)

    return {level: arrange([i for i, p in enumerate(places) if p['level'] == level], 0)
            for level in (3, 2)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('xlsx', type=Path)
    parser.add_argument('response', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--site-data', type=Path, help='Also export the compact indexed snapshot')
    args = parser.parse_args()
    points = read_tree(json.loads(args.response.read_text(encoding='utf-8')))
    province = next(iter(points))
    report = compare(read_sheet(args.xlsx, province), points)
    source = dict(attribution='数据来源：国家地理信息公共服务平台·天地图（行政区划服务 V2）',
                  documentation='http://lbs.tianditu.gov.cn/server/administrative2.html',
                  endpoint='https://api.tianditu.gov.cn/v2/administrative',
                  parameters=dict(keyword=province, childLevel=2, extensions=False),
                  snapshotTime=datetime.fromtimestamp(args.response.stat().st_mtime).astimezone().isoformat(),
                  responseSHA256=hashlib.sha256(args.response.read_bytes()).hexdigest())
    report.update(source=source, workbook=args.xlsx.name,
                  workbookSHA256=hashlib.sha256(args.xlsx.read_bytes()).hexdigest())
    snapshot = dict(source=source, sourceCRS='EPSG:4490',
                    centerOrder=['longitude', 'latitude'], province=points.pop(province),
                    places=list(points.values()))
    snapshot['index'] = spatial_index(snapshot['places'])
    if args.site_data:
        args.site_data.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(',', ':')) + '\n',
                                  encoding='utf-8')
    args.output.mkdir(parents=True, exist_ok=True)
    for name, data in [('places', snapshot), ('comparison', report)]:
        path = args.output / f'{province}-{name}.json'
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print(path)


if __name__ == '__main__':
    main()
