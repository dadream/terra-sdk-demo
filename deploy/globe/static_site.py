"""Promote verified static products on a shared Linux bind mount, without touching the API."""
import argparse
import ctypes
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re

# Only generated public site entries may move. Rollback material stays outside the mount.
ORDER = ('product.css', 'styles.css', 'product.js', 'datasets.js', 'site.js', 'manual.js', 'assets', 'contact', 'showcase',
         'docs', 'products', 'license', 'services', 'skills', 'demo', 'downloads', 'index.html')


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(file):
    sha = hashlib.sha256()
    with file.open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            sha.update(block)
    return sha.hexdigest()


def inventory(root):
    result = {}
    for file in sorted(root.rglob('*')):
        require(not file.is_symlink() and re.fullmatch('[a-zA-Z0-9][a-zA-Z0-9._-]*', file.name),
                'Invalid file ' + file.name)
        if file.is_dir():
            continue
        require(file.is_file(), 'Expected an ordinary file')
        result[file.relative_to(root).as_posix()] = digest(file)
    return result


def check(site):
    info = json.loads((site/'assets/release.json').read_bytes())
    catalog = json.loads((site/'downloads/index.json').read_bytes())
    require(info['deployment'] == 'production' and info['tag'] == catalog['sdk']['tag'],
            'Mismatched site and SDK release')
    page = (site/'downloads/index.html').read_text()
    for product, kinds in [('sdk', ['web', 'npm', 'skills']), ('builder', ['builder', 'services', 'tools'])]:
        group = catalog[product]
        require(re.fullmatch(r'v\d+\.\d+\.\d+(-[A-Za-z0-9.-]+)?', group['tag']), 'Invalid tag')
        base = '/downloads/' if product == 'sdk' else '/downloads/builder/' + group['tag'] + '/'
        require([row['kind'] for row in group['assets']] == kinds, 'Unexpected product packages')
        for row in group['assets']:
            url = base + row['file']
            require(re.fullmatch(r'terra-[a-zA-Z0-9.-]+\.(tgz|tar\.gz)', row['file']) and
                    url == row['url'] and f'href="{url}"' in page, 'Expected a local package link')
            file = site/url[1:]
            require(file.stat().st_size == row['bytes'] and digest(file) == row['sha256'],
                    'Invalid archive: ' + url)
    require(not list((site/'downloads').rglob('*-source.tar.gz')), 'Unexpected source archive')
    return info


def exchange(first, second):
    # renameat2(RENAME_EXCHANGE) keeps both directory entries available to readers.
    rename = ctypes.CDLL(None, use_errno=True).renameat2
    if rename(-100, os.fsencode(first), -100, os.fsencode(second), 2):
        code = ctypes.get_errno()
        raise OSError(code, os.strerror(code))


def promote(mount, slot, rollback=False):
    require(mount.is_dir() and slot.is_dir() and not mount.is_symlink() and not slot.is_symlink(),
            'Expected real directories')
    mount, slot = mount.resolve(), slot.resolve()
    require(mount != slot and mount not in slot.parents and slot not in mount.parents and
            mount.stat().st_dev == slot.stat().st_dev, 'Use separate directories on the same filesystem')
    with (mount.parent/'.terra-static.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        old, new = inventory(mount), inventory(slot)
        names = {p.name for p in slot.iterdir()} | {p.name for p in mount.iterdir()}
        require(names.issubset(ORDER), 'Unexpected top-level site entry')
        meta = slot.parent/'static-switch.json'
        if rollback:
            state = json.loads(meta.read_bytes())
            require(state['mount'] == str(mount) and old == state['new'] and new == state['old'],
                    'Files changed since promotion')
        else:
            info = check(slot)
            prior = json.loads((mount/'assets/release.json').read_bytes())
            for key in ('deployment','globeDatasets','beijingDataset','beijing128Dataset'):
                require(info.get(key) == prior.get(key), 'Different data configuration: ' + key)
            require(bool(info.get('terrainDemo')) == bool(prior.get('terrainDemo')), 'Different job setup')
            with meta.open('x') as out:
                json.dump(dict(mount=str(mount), old=old, new=new), out, indent=2)
        undo = []
        try:
            for name in ORDER:
                current, candidate = mount/name, slot/name
                if current.exists() and candidate.exists():
                    exchange(current, candidate)
                    undo.append((exchange, current, candidate))
                elif candidate.exists():
                    candidate.rename(current)
                    undo.append((Path.rename, current, candidate))
                elif current.exists():
                    current.rename(candidate)
                    undo.append((Path.rename, candidate, current))
            require(inventory(mount) == new and inventory(slot) == old, 'Unexpected switch result')
        except BaseException:
            for function, left, right in reversed(undo):
                function(left, right)
            raise


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['inspect','activate','rollback'])
    parser.add_argument('site', type=Path)
    parser.add_argument('slot', nargs='?', type=Path)
    args = parser.parse_args()
    if args.action == 'inspect':
        check(args.site)
        print(json.dumps(inventory(args.site), sort_keys=True))
    else:
        if not args.slot:
            parser.error('Provide a candidate directory outside the mount')
        promote(args.site, args.slot, args.action == 'rollback')
        print(args.action, args.site)
