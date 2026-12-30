"""Compare a Tianditu V2 province with the official XLSX without editing either source."""
import argparse
from collections import Counter
from datetime import datetime
import hashlib
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[5] / 'tools'))
from showcase.divisions import read_sheet, read_tree
from showcase.kdtree import spatial_index as build_index


def compare(sheet, points):
    api = {gb: (p['name'], p['pgb'], p['level']) for gb, p in points.items()}
    changes = [dict(gb=gb, excel=sheet.get(gb), api=api.get(gb))
               for gb in sorted(sheet.keys() | api.keys()) if sheet.get(gb) != api.get(gb)]
    return dict(excelCounts=Counter(r[2] for r in sheet.values()),
                apiCounts=Counter(r[2] for r in api.values()),
                identicalCounties=sum(row[2] == 2 and row == sheet.get(gb) for gb, row in api.items()),
                fields=['name', 'pgb', 'level'], differences=changes)


def spatial_index(places):
    """Preserve the site's original level order, including empty groups."""
    groups = build_index(places, group_by='level')
    return {level: groups.get(str(level), []) for level in (3, 2)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('xlsx', type=Path)
    parser.add_argument('response', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--site-data', type=Path, help='Also export the compact indexed snapshot')
    args = parser.parse_args()
    points = read_tree(json.loads(args.response.read_text(encoding='utf-8')), levels=(4, 3, 2))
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
    outputs = [(args.output / f'{province}-places.json', snapshot),
               (args.output / f'{province}-comparison.json', report)]
    for path in [args.site_data, *(p for p, _ in outputs)]:
        if path and path.exists() and (path.samefile(args.response) or path.samefile(args.xlsx)):
            parser.error(f'Refusing to overwrite input: {path}')
    args.output.mkdir(parents=True, exist_ok=True)
    if args.site_data:
        args.site_data.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(',', ':')) + '\n',
                                  encoding='utf-8')
    for path, data in outputs:
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print(path)


if __name__ == '__main__':
    main()
