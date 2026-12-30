"""Look up a nine-digit Tianditu GB code by exact division names, broadest first."""
import argparse
from itertools import combinations
from pathlib import Path
import re
import xml.etree.ElementTree as ET
from zipfile import BadZipFile, ZipFile


WORKBOOK = Path(__file__).resolve().parents[2] / 'apps/site/showcase/places/tools/xzqh2020-03.xlsx'
COLUMNS = ['id', '省name', '省gb', '市name', '市gb', '县name', '县gb']


def divisions(path=WORKBOOK):
    """Yield province, city and county (name, GB) pairs in workbook order."""
    with ZipFile(path) as book:
        strings = [''.join(s.itertext()) for s in ET.fromstring(book.read('xl/sharedStrings.xml'))]
        sheet = ET.fromstring(book.read('xl/worksheets/sheet1.xml'))

    def values(row):
        for cell in row:
            value = cell.findtext('{*}v')
            if cell.get('t') == 's':
                if not value or not value.isdecimal() or int(value) >= len(strings):
                    raise ValueError('Invalid XLSX shared string')
                value = strings[int(value)]
            yield value

    rows = iter(sheet.findall('.//{*}row'))
    if list(values(next(rows, ()))) != COLUMNS:
        raise ValueError('Unexpected XLSX columns')
    for number, row in enumerate(rows, 2):
        cells = list(values(row))
        pairs = tuple(zip(cells[1::2], cells[2::2]))
        if len(cells) != len(COLUMNS) or any(
                not name or not name.strip() or not re.fullmatch(r'156[0-9]{6}', code or '')
                for name, code in pairs):
            raise ValueError(f'Invalid XLSX row {number}')
        yield pairs


def lookup(*names, workbook=WORKBOOK):
    """Resolve one name or an ordered path, rejecting ambiguous matches."""
    if not 1 <= len(names) <= 3 or any(not isinstance(n, str) or not n.strip() for n in names):
        raise ValueError('Expected one to three non-empty division names')
    names = tuple(n.strip() for n in names)
    matches = {}
    for row in divisions(workbook):
        for levels in combinations(range(3), len(names)):
            if tuple(row[i][0] for i in levels) == names:
                last = levels[-1]
                path = ' / '.join(name for name, _ in row[:last+1])
                matches.setdefault(row[last][1], path)
    if not matches:
        raise ValueError('No matching division for ' + ' / '.join(names))
    if len(matches) > 1:
        candidates = ', '.join(f'{path} ({gb})' for gb, path in matches.items())
        raise ValueError(f'Ambiguous division, specify parent names: {candidates}')
    return next(iter(matches))


def read_sheet(path, province):
    """Return the province's records keyed by GB for the V2 snapshot comparison."""
    records = {}
    for row in divisions(path):
        if row[0][1] != province:
            continue
        parent = '156000000'
        for level, (name, code) in zip((4, 3, 2), row):
            # Municipalities and some directly administered counties repeat a parent GB.
            if code != parent:
                item = (name, parent, level)
                if records.setdefault(code, item) != item:
                    raise ValueError(f'Conflicting XLSX hierarchy for {code}')
            parent = code
    if not records:
        raise ValueError(f'Province missing from XLSX: {province}')
    return records


def read_tree(response, levels=None):
    """Flatten one boundary-free V2 tree. An optional level path requires full coverage."""
    data = response.get('data')
    roots = data.get('district') if isinstance(data, dict) else None
    if response.get('status') != 200 or not isinstance(roots, list) or len(roots) != 1:
        raise ValueError('Expected one successful administrative root')
    points = {}

    def visit(node, parent, depth):
        if not isinstance(node, dict):
            raise ValueError('Invalid administrative node')
        gb, pgb, level, name = (node.get(key) for key in ('gb', 'pgb', 'level', 'name'))
        if not isinstance(gb, str) or not re.fullmatch(r'156[0-9]{6}(?:[0-9]{3})*', gb) or gb in points:
            raise ValueError(f'Invalid or duplicate GB: {gb}')
        if (type(level) is not int or not 0 <= level <= 4 or not isinstance(name, str) or not name.strip()
                or not isinstance(pgb, str) or 'boundary' in node or (level == 4 and pgb != '156000000')
                or (parent and (pgb != parent['gb'] or level >= parent['level']))):
            raise ValueError(f'Unexpected administrative record: {gb}')
        center = node.get('center')
        xy = [center.get('lng'), center.get('lat')] if isinstance(center, dict) else None
        if not xy or not all(type(v) in (float, int) and 0 < v <= limit for v, limit in zip(xy, (180, 90))):
            raise ValueError(f'Invalid center: {gb}')
        points[gb] = dict(gb=gb, pgb=pgb, name=name, level=level, center=xy)
        children = node.get('children', [])
        if not isinstance(children, list) or (levels is not None and (
                depth >= len(levels) or level != levels[depth] or len(gb) != 9 or
                bool(children) != (depth + 1 < len(levels)))):
            raise ValueError(f'Unexpected child depth: {gb}')
        for child in children:
            visit(child, node, depth + 1)

    visit(roots[0], None, 0)
    return points


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('names', nargs='+')
    parser.add_argument('--xlsx', type=Path, default=WORKBOOK)
    args = parser.parse_args()
    try:
        print(lookup(*args.names, workbook=args.xlsx))
    except (OSError, ValueError, KeyError, BadZipFile, ET.ParseError) as error:
        parser.error(str(error))


if __name__ == '__main__':
    main()
