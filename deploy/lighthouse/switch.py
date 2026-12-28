"""Host-side Caddy transaction. Only touch the gateway block and site mount."""
import json
import os
from pathlib import Path
import re
import subprocess
import time
from urllib.parse import urlsplit

from checks import fetch, require, sha

ROOT = Path('/opt/terra')
CADDY = ROOT / 'deploy/Caddyfile'
ENV = ROOT / '.env'
GATEWAYS = Path('/srv/terra/gateways')


def sudo(*args, timeout=120):
    # Never log compose config, credentials or credential-bearing file contents.
    return subprocess.run(['sudo','-n',*args], stdout=subprocess.PIPE, check=True,
                          timeout=timeout).stdout.decode()


def replace_routes(text, alias, beijing=None, beijing128=None, *, packed=False):
    require(re.fullmatch('tgw-[a-f0-9]{12}', alias), 'Invalid gateway alias')
    begin, end = '# BEGIN terra-gateway', '# END terra-gateway'
    require(not beijing128 or (beijing and beijing != beijing128),
            '128 preview requires a distinct 64 dataset')
    preview = ''
    for dataset in (beijing, beijing128):
        if not dataset:
            continue
        require(re.fullmatch('bj-glo90-[a-f0-9]{16}', dataset), 'Invalid Beijing dataset')
        preview += f"""
    handle /terra/v1/datasets/{dataset}/* {{
        header Access-Control-Expose-Headers "ETag, X-Terra-Format-Version, X-Terra-Checksum, X-Terra-No-Descendants"
        reverse_proxy {dataset}:8080
    }}"""
    ps = alias + '-ps' if packed else 'imagery'
    block = f"""{begin}{preview}
    handle /__local/* {{
        respond "" 404
    }}
    handle /terra/v1/imagery/ps-1k/* {{
        reverse_proxy {ps}:8080 {{
            header_up -Cookie
            header_up -Authorization
        }}
    }}
    @gateway path /api/datasets/v1/catalog /terra/v1/datasets/globe/* /terra/v1/datasets/globe-* /terra/v1/imagery/* /demo/globe/ /demo/globe/index.html
    handle @gateway {{
        header Access-Control-Expose-Headers "ETag, X-Terra-Format-Version, X-Terra-Checksum, X-Terra-No-Descendants, X-Terra-Imagery-Stream"
        reverse_proxy {alias}:8080 {{
            header_up -Cookie
            header_up -Authorization
        }}
    }}
    {end}"""
    if begin in text or end in text:
        require(text.count(begin) == text.count(end) == 1, 'Ambiguous gateway markers')
        pattern = re.escape(begin) + r'.*?' + re.escape(end)
    else:
        pattern = (r'handle /terra/v1/datasets/globe/\* \{\s*reverse_proxy terrain-globe:8080\s*\}'
                   r'\s*handle /terra/v1/imagery/\* \{\s*reverse_proxy imagery:8080\s*\}')
    updated, count = re.subn(pattern, block, text, flags=re.S)
    require(count == 1 and 'terrain-1k:8080' in updated, 'Unexpected edge layout')
    return updated.replace('header @static Cache-Control "public, max-age=3600, must-revalidate"',
                           'header @static Cache-Control "no-cache, must-revalidate"')


def host_env(name):
    require(name in ('TERRA_PUBLIC_ORIGIN','TERRA_SITE_DIR'), 'Unexpected setting')
    value = sudo('sed', '-n', 's/^' + name + '=//p', ENV).strip()
    require(value and '\n' not in value, 'Missing or repeated ' + name)
    return value


def public_origin():
    value = host_env('TERRA_PUBLIC_ORIGIN')
    parsed = urlsplit(value)
    require(parsed.hostname and value == 'http://' + parsed.hostname and
            re.fullmatch(r'[a-z0-9.-]+', parsed.hostname), 'Expected deployed HTTP origin')
    return value


def descriptor(site):
    require(re.fullmatch(r'/srv/terra/(?:sites|gateways)/[A-Za-z0-9._/-]+', site)
            and '..' not in site, 'Invalid site mount')
    data = Path(site, 'assets/release.json').read_bytes()
    require(json.loads(data).get('version'), 'Invalid release descriptor')
    return data


def install(source, site):
    descriptor(site)
    temp = CADDY.with_name('Caddyfile.' + str(os.getpid()) + '.next')
    sudo('install', '-m', '0644', source, temp)
    sudo('mv', '-f', temp, CADDY)
    sudo('sed', '-i', 's|^TERRA_SITE_DIR=.*$|TERRA_SITE_DIR=' + site + '|', ENV)
    sudo('docker', 'compose', '--env-file', ENV, '-f', ROOT / 'deploy/compose.yaml', 'up',
         '-d', '--no-deps', '--force-recreate', '--pull', 'never', 'edge')
    require(sudo('cat', CADDY) == source.read_text() and host_env('TERRA_SITE_DIR') == site,
            'Edge configuration changed')
    for _ in range(20):
        if sudo('docker', 'inspect', '-f', '{{.State.Running}}', 'terra-edge-1').strip() == 'true':
            time.sleep(1)
            return
        time.sleep(1)
    raise RuntimeError('Edge did not start')


def rollback(folder):
    backup = folder/'rollback'
    state = json.loads((backup/'pending.json').read_text())
    require(not (backup/'restored.ok').exists() and state['name'] == folder.name,
            'No pending edge change')
    original = backup/'Caddyfile'
    site = state['site']
    old = descriptor(site)
    require(sha(old) == state['descriptor'] and sha(original.read_bytes()) == state['original'],
            'Rollback files changed')
    origin = public_origin()
    require(sha(sudo('cat', CADDY).encode()) in (state['original'], state['edge']) and
            host_env('TERRA_SITE_DIR') in (site, str(folder/'site')) and origin == state['origin'],
            'Refusing to overwrite an unrelated change')
    install(original, site)
    require(fetch('127.0.0.1', 80, origin, '/assets/release.json')[0] == old,
            'Failed to verify rolled back site')
    (backup/'restored.ok').write_text(state['original']+'\n')


def switch(folder, origin, verify):
    site = host_env('TERRA_SITE_DIR')
    old = descriptor(site)
    original = sudo('cat', CADDY)
    info = json.loads((folder/'site/assets/release.json').read_text())
    candidate = replace_routes(original, folder.name, info.get('beijingDataset'),
                               info.get('beijing128Dataset'), packed=bool(info.get('globeDatasets')))
    if info.get('globeDatasets'):
        private = '    @production path /api/terrain/v1/* /terra/v1/datasets/job-*'
        candidate = candidate.replace(private + '\n', private + ' /terra/v1/imagery/job-*\n')
        require(candidate.count(private + ' /terra/v1/imagery/job-*\n') == 1 and
                candidate.index(private) < candidate.index('# BEGIN terra-gateway'),
                'Missing private routes ahead of the public imagery matcher')
    require(candidate != original and site != str(folder/'site'), 'Candidate already in use')
    config = folder/'Caddyfile.next'
    config.write_text(candidate)
    image = sudo('docker','inspect','--format','{{.Image}}','terra-edge-1').strip()
    sudo('docker', 'run', '--rm', '--pull', 'never', '--network', 'none',
         '-e', 'TERRA_LIGHTHOUSE_IP=' + urlsplit(origin).hostname,
         '-v', str(config)+':/etc/caddy/Caddyfile:ro', image, 'caddy', 'validate',
         '--config','/etc/caddy/Caddyfile','--adapter','caddyfile')
    backup = folder/'rollback'
    backup.mkdir(mode=0o700)
    (backup/'Caddyfile').write_text(original)
    state = dict(name=folder.name, site=site, descriptor=sha(old), origin=origin,
                 original=sha(original.encode()), edge=sha(candidate.encode()))
    require(sudo('cat', CADDY) == original and host_env('TERRA_SITE_DIR') == site
            and public_origin() == origin, 'Host changed while validating edge')
    pending = backup/'pending.json'
    with pending.open('x') as out:
        json.dump(state, out)
        out.flush()
        os.fsync(out.fileno())
    try:
        install(config, str(folder/'site'))
        verify()
        (folder/'active.ok').write_text(folder.name + '\n')
    except BaseException:
        rollback(folder)
        raise
