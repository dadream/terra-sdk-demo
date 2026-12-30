#!/usr/bin/env python3
"""Switch the existing workstation user service to this Demo checkout, or restore its base unit."""
import argparse
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import tempfile
import time
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
UNIT = 'terra-sdk-web-local.service'
SYSTEMD = Path(os.getenv('XDG_CONFIG_HOME', Path.home() / '.config')) / 'systemd/user'
DROP_IN = SYSTEMD / (UNIT + '.d') / 'zz-three-repos.conf'
MARKER = '# Managed by terra-sdk-demo/deploy/workstation/service.py\n'


def service(*options):
    return subprocess.check_output(['systemctl', '--user', *options], text=True, timeout=100).strip()


def render(release, upstream, mount, catalog=None, lan_address=None):
    url = urlsplit(upstream)
    if (url.scheme != 'http' or not url.hostname or url.username is not None or
            upstream != 'http://' + url.netloc or not re.fullmatch(r'[a-zA-Z0-9.:-]+', url.netloc)):
        raise ValueError('Specify one HTTP upstream origin without credentials or path')
    if url.port == 0 or (url.hostname in ('localhost', '127.0.0.1') and url.port == 18766):
        raise ValueError('Invalid or recursive upstream')
    node = shutil.which('node')
    if not node:
        raise RuntimeError('Node.js not found')
    for path in (ROOT, release, mount, node):
        if not re.fullmatch(r'/[a-zA-Z0-9_./+-]+', str(path)):
            raise ValueError('Use absolute paths with simple characters')
    if not ROOT.is_relative_to(mount) or not mount.is_mount():
        raise ValueError('Demo checkout must be on the supplied data mount')
    next(mount.iterdir(), None)
    # All runtime state belongs to the new checkout. Read the SDK as a release
    # input only. No paths from the previous checkout enter the new unit.
    output = ROOT / 'dist/workstation'
    options = {}
    if catalog:
        if not re.fullmatch(r'/[a-zA-Z0-9_./+-]+', str(catalog)) or catalog.is_relative_to(output / 'site'):
            raise ValueError('Point to a separate local inventory directory')
        subprocess.run([node, '-e', "require('./production/catalog').catalog(process.argv[1])",
                        str(catalog)], cwd=ROOT, check=True)
        options = dict(TERRA_WORKSTATION_CATALOG=str(catalog), TERRA_TERRAIN_DEMO="1",
                       TERRA_GLO90_REVISION="9b03ea07f5f005f9", TERRA_SRTM_REVISION="57549e79cf5a5cc4",
                       TERRA_BLUE_MARBLE_REVISION="img-0a77675444c17850c39d8593")
    if lan_address:
        private = ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')
        if not any(lan_address in ipaddress.ip_network(net) for net in private) or lan_address.packed[-1] in (0, 255):
            raise ValueError('Expected a private workstation IPv4 host in a /24 LAN')
        if url.hostname == str(lan_address) and url.port == 18766:
            raise ValueError('Recursive workstation upstream')
    options['TERRA_WORKSTATION_LAN_ADDRESS'] = str(lan_address or '')
    optional = ''.join(f'Environment={key}={value}\n' for key, value in options.items())
    output.mkdir(parents=True, exist_ok=True)
    # Test outside the running root. Leave the current release available until restart.
    with tempfile.TemporaryDirectory(dir=output) as stage:
        env = {k:v for k,v in os.environ.items() if not k.startswith('TERRA_')}
        env.update(options, TERRA_DEMO_MODE='production', TERRA_SITE_DIR=str(Path(stage) / 'site'))
        subprocess.run([node, 'scripts/build_site.js', release], cwd=ROOT, env=env, check=True)
        subprocess.run([node, 'tests/site.js'], cwd=ROOT, env=env, check=True)
    return MARKER + f"""[Unit]
Description=Terra SDK Demo and data gateway on port 18766
[Service]
WorkingDirectory={ROOT}
{optional}Environment=PORT=18766
Environment=TERRA_UPSTREAM_ORIGIN={upstream}
Environment=TERRA_DEMO_MODE=production
Environment=TERRA_SITE_DIR={output}/site
Environment=SITE_ROOT={output}/site
Environment=TERRA_IMAGERY_CACHE_DIR={output}/imagery-cache
Environment=TERRA_IMAGERY_DISK_MIB=64
Environment=TERRA_IMAGERY_MEMORY_MIB=16
Environment=TERRA_TERRAIN_MEMORY_MIB=16
Environment=TERRA_TERRAIN_CONCURRENCY=12
UnsetEnvironment=TERRA_LOCAL_BING TERRA_BING_HTTPS_PROXY TERRA_ESRI_MAPSERVER TIANDITU_TOKEN BING_MAPS_KEY TERRA_ESRI_TOKEN
ExecStartPre=
ExecStartPre=/usr/bin/mountpoint -q {mount}
ExecStartPre={node} scripts/build_site.js {release}
ExecStart=
ExecStart={node} deploy/workstation/serve.js
"""


def write(config):
    DROP_IN.parent.mkdir(parents=True, exist_ok=True)
    if config is None:
        DROP_IN.unlink(missing_ok=True)
    else:
        with tempfile.NamedTemporaryFile('w', dir=DROP_IN.parent, delete=False) as handle:
            handle.write(config)
        os.replace(handle.name, DROP_IN)


def restart(managed):
    service('daemon-reload')
    service('restart', UNIT)
    pid = int(service('show', '-p', 'MainPID', '--value', UNIT))
    if pid <= 0:
        raise RuntimeError('No running service')
    for _ in range(35):
        client = http.client.HTTPConnection('127.0.0.1', 18766, timeout=2)
        try:
            client.request('GET', '/__local/imagery/status', headers={'Connection': 'close'})
            response = client.getresponse()
            state = json.loads(response.read(16384))
            if response.status != 200 or managed and state.get('pid') != pid:
                raise RuntimeError('Unexpected local control response')
            if managed and Path(f'/proc/{pid}/cwd').resolve() != ROOT:
                raise RuntimeError('Unexpected working directory')
            print('18766 active', pid, 'managed' if managed else 'original')
            return
        except ConnectionRefusedError:
            time.sleep(.2)
        finally:
            client.close()
    raise RuntimeError('Service did not start')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='action', required=True)
    install = commands.add_parser('install')
    install.add_argument('--release', type=Path, required=True)
    install.add_argument('--upstream', required=True)
    install.add_argument('--mount', type=Path, required=True)
    install.add_argument('--glo90-catalog', type=Path, help='Enable dual public datasets and read-only selection with this GLO-90 inventory')
    install.add_argument('--lan-address', type=ipaddress.IPv4Address,
                         help='Allow public imagery via this private IPv4 address from its /24 LAN')
    commands.add_parser('rollback')
    args = parser.parse_args()
    if not service('show', '-p', 'FragmentPath', '--value', UNIT):
        parser.error('Existing workstation service required')
    if DROP_IN.is_symlink():
        parser.error('Unexpected symbolic link')
    prior = DROP_IN.read_text() if DROP_IN.is_file() else None
    if prior is not None and not prior.startswith(MARKER):
        parser.error('Unmanaged configuration exists')
    if args.action == 'rollback' and not prior:
        parser.error('No managed configuration to roll back')
    config = (render(args.release.resolve(strict=True), args.upstream, args.mount.resolve(strict=True),
                     args.glo90_catalog.resolve(strict=True) if args.glo90_catalog else None, args.lan_address)
              if args.action == 'install' else None)

    def interrupt(*_):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, interrupt)
    try:
        write(config)
        restart(bool(config))
    except BaseException:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        write(prior)
        restart(bool(prior))
        raise


if __name__ == '__main__':
    main()
