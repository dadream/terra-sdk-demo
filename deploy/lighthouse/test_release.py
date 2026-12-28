"""No Docker, network, shell, production files or real images needed."""
import argparse
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import checks
import release
import switch

BJ64 = 'bj-glo90-07af3004cabdf400'
BJ128 = 'bj-glo90-f1d21af6e7a4e647'
CADDY = """(terra_routes) {
    handle /terra/v1/datasets/ps-1k/* { reverse_proxy terrain-1k:8080 }
    handle /terra/v1/datasets/globe/* { reverse_proxy terrain-globe:8080 }
    handle /terra/v1/imagery/* { reverse_proxy imagery:8080 }
}
example.test { import terra_routes }
other.test { respond "other" }
"""


class Candidate(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.site = self.root/'site'
        for directory in ('assets','demo/globe','downloads'):
            (self.site/directory).mkdir(parents=True)
        info = dict(version='0.2.0',deployment='production',runtime={'id':'release-id'})
        listing = dict(targets=['web','npm','source'],sdk_version=info['version'],web_release_id='release-id')
        for part in listing['targets']:
            name = 'terra-sdk-0.2.0-'+part+('.tgz' if part=='npm' else '.tar.gz')
            body = part.encode()
            (self.site/'downloads'/name).write_bytes(body)
            info[part] = '/downloads/'+name
            listing[part+'_archive'] = name
            info[part+'Sha256'] = listing[part+'_sha256'] = release.sha(body)
        (self.site/'downloads/release_manifest.json').write_text(json.dumps(listing))
        (self.site/'assets/release.json').write_text(json.dumps(info))
        (self.site/'demo/globe/index.html').write_text('<html data-deployment="production">')
        self.args = argparse.Namespace(site=self.site,out=self.root/'out',bundle_images=False,
                                       **{k+'_image':k for k in release.IMAGES})
        self.origin = 'http://example.test'
        self.edge = CADDY
        self.pointer = '/srv/terra/sites/old'
        self.previous = b'{"version":"0.1.0"}'
        self.calls = []
        self.replace(release.subprocess,'check_output',side_effect=lambda args,**kw:
                     'sha256:'+release.sha(args[-1].encode()))
        self.replace(release,'DATABASE',new=self.root)
        self.replace(release,'sudo',side_effect=self.docker)
        self.replace(switch,'sudo',side_effect=self.host)
        self.replace(switch,'descriptor',return_value=self.previous)
        self.replace(switch,'fetch',return_value=(self.previous,{}))
        self.replace(switch.time,'sleep')
        self.replace(release,'endpoint',return_value=('demo','172.26.0.2'))
        self.replace(release,'quiet')
        self.verify = self.replace(release,'verify')

    def replace(self, obj, name, **kwargs):
        active = patch.object(obj,name,**kwargs)
        self.addCleanup(active.stop)
        return active.start()

    def docker(self,*args,**kwargs):
        self.calls.append(args)
        if args[:3] == ('docker','image','inspect'):
            return args[-1]
        if args[:2] == ('docker','run'):
            self.assertIn('none',args)
            if 'prepare' in args:
                path = self.folder/'snapshot'
                (path/'report.json').write_text(json.dumps(dict(
                    content_revision=release.REVISION, storage='external')))
                (path/'database.sha256').write_bytes((self.folder/'database.sha256').read_bytes())
        return ''

    def host(self,*args):
        if args[0]=='cat':
            return self.edge
        if args[0]=='sed':
            if args[1]=='-n':
                return self.origin if 'ORIGIN' in args[2] else self.pointer
            self.pointer = args[2].split('=')[-1][:-1]
        if args[0]=='install':
            self.staged = args[-2].read_text()
        if args[0]=='mv':
            self.edge = self.staged
        if args[:2]==('docker','inspect'):
            return 'true'
        return ''

    def stage(self):
        self.folder = release.pack(self.args)
        release.stage(self.folder)
        self.assertTrue((self.folder/'candidate.ok').exists())
        self.assertEqual(self.edge,CADDY)
        self.assertNotIn(switch.ENV,[arg for call in self.calls for arg in call])
        self.assertNotIn(self.folder/'edge.yaml',[arg for call in self.calls for arg in call])

    def test_globe_packs(self):
        name = 'tgw-122334455661'
        pinned = switch.replace_routes(CADDY,name,BJ64,BJ128,packed=True)
        self.assertIn('reverse_proxy '+name+'-ps:8080',pinned)
        self.assertIn('reverse_proxy '+name+':8080',pinned)
        self.assertNotIn('reverse_proxy imagery:8080',pinned)
        self.assertEqual(pinned.count('header_up -Cookie'),2)
        self.assertIn('other.test { respond "other" }',pinned)
        self.assertEqual(switch.replace_routes(pinned,name,BJ64,BJ128,packed=True),pinned)

    def test_preview_route(self):
        name = 'tgw-0123456789ab'
        dataset = BJ64
        enabled = switch.replace_routes(CADDY, name, dataset)
        self.assertIn('/datasets/' + dataset + '/*', enabled)
        self.assertIn('reverse_proxy ' + dataset + ':8080', enabled)
        self.assertIn('/datasets/globe/*', enabled)
        self.assertEqual(switch.replace_routes(enabled, name), switch.replace_routes(CADDY, name))
        with self.assertRaises(ValueError):
            switch.replace_routes(CADDY, name, 'globe')

    def test_dual_preview_routes(self):
        name = 'tgw-0123456789ab'
        original = switch.replace_routes(CADDY, name, BJ64)
        enabled = switch.replace_routes(original, name, BJ64, BJ128)
        for dataset in (BJ64, BJ128):
            self.assertEqual(enabled.count('/datasets/' + dataset + '/*'), 1)
            self.assertEqual(enabled.count('reverse_proxy ' + dataset + ':8080'), 1)
        self.assertEqual(switch.replace_routes(enabled, name, BJ64, BJ128), enabled)
        self.assertEqual(switch.replace_routes(enabled, name, BJ64), original)
        for first, second in ((None, BJ128), (BJ64, BJ64), (BJ64, 'invalid')):
            with self.assertRaises(ValueError):
                switch.replace_routes(CADDY, name, first, second)

    def test_preview_runtime(self):
        base = '/assets/preview-0123456789abcdef/'
        assets = self.site / base[1:]
        assets.mkdir()
        files = {}
        for name in ('terra_browser_bundle.js', 'terra_worker.js', 'terra_sdk.wasm'):
            (assets/name).write_bytes(name.encode())
            files[name] = checks.sha(name.encode())
        info = checks.production(self.site)
        info.update(beijingDataset=BJ64, beijing128Dataset=BJ128,
                    beijing128Runtime=dict(base=base, files=files))
        html = (f'<html data-deployment="production" data-beijing="{BJ64}" '
                f'data-beijing128="{BJ128}" data-beijing-sdk="{base}">')
        (self.site/'assets/release.json').write_text(json.dumps(info))
        (self.site/'demo/globe/index.html').write_text(html)
        self.assertEqual(checks.production(self.site), info)
        for attr in ('data-beijing=', 'data-beijing128=', 'data-beijing-sdk='):
            with self.assertRaises(ValueError):
                checks.preview_assets(info, html.replace(attr, 'invalid='), lambda url: b'')
        with self.assertRaisesRegex(ValueError, 'runtime mismatch'):
            checks.preview_assets(info, html, lambda url: b'wrong version')
        (assets/'terra_sdk.wasm').write_bytes(b'wrong version')
        with self.assertRaisesRegex(ValueError, 'terra_sdk.wasm'):
            release.pack(self.args)

    def test_preview_dimension(self):
        for dataset, dim in ((BJ64, 64), (BJ128, 128)):
            prefix = '/terra/v1/datasets/' + dataset + '/'
            data = dict(root_patch_count=8, detail_patch_count=12,
                        max_reconstructable_level=14, prefix_closed=True)
            manifest = dict(dataset_id=dataset, patch_dim=dim, textures=[], availability=data,
                            endpoints=dict(root=prefix + 'roots/{i}/{j}/{k}',
                                           detail=prefix + 'patches/{i}/{j}/{k}'))
            revision = dataset.rsplit('-', 1)[1]
            folder = self.root/revision
            folder.mkdir()
            (folder/'report.json').write_text(json.dumps(dict(
                content_revision='globe-' + revision, availability=data)))
            (folder/'globe.bootstrap.bin').write_bytes(b'bootstrap')
            def read(url):
                self.assertEqual(url, prefix+'manifest')
                return json.dumps(manifest), {}
            with patch.object(checks, 'Path', return_value=self.root), patch.object(
                    checks, 'check_records') as records:
                checks.beijing_terrain(read, dataset, dim)
                records.assert_called_once_with(read, prefix, b'bootstrap')
                with self.assertRaisesRegex(ValueError, 'Invalid Beijing terrain'):
                    checks.beijing_terrain(read, dataset, 192 - dim)

    def test_switch_restore(self):
        self.stage()
        release.activate(self.folder,False)
        self.assertIn(self.folder.name,self.edge)
        self.assertIn('other.test',self.edge)
        self.assertIn('/__local/*',self.edge)
        self.assertEqual(switch.replace_routes(self.edge,self.folder.name),self.edge)
        self.assertEqual(self.pointer,str(self.folder/'site'))
        self.assertIn(switch.ENV,[arg for call in self.calls for arg in call])
        switch.rollback(self.folder)
        self.assertEqual(self.edge,CADDY)
        self.assertEqual(self.pointer,'/srv/terra/sites/old')
        with self.assertRaises(ValueError):
            switch.rollback(self.folder)

    def test_interruption_restores(self):
        self.stage()
        self.verify.side_effect = [None,KeyboardInterrupt()]
        with self.assertRaises(KeyboardInterrupt):
            release.activate(self.folder,True)
        self.assertTrue((self.folder/'rollback/restored.ok').exists())
        self.assertEqual(self.edge,CADDY)
        self.assertIn('down',self.calls[-1])

    def test_reject_external_edit(self):
        self.stage()
        release.activate(self.folder,False)
        self.edge += '\n# independent edit'
        with self.assertRaisesRegex(ValueError,'unrelated'):
            switch.rollback(self.folder)
        self.assertIn('independent edit',self.edge)

    def test_fail_before_switch(self):
        self.stage()
        self.verify.side_effect = ValueError('unavailable dependency')
        with self.assertRaisesRegex(ValueError,'dependency'):
            release.activate(self.folder,False)
        self.assertEqual(self.edge,CADDY)
        self.assertIn('down',self.calls[-1])

    def test_production_markers(self):
        for asset in ('assets/release.json','demo/globe/index.html'):
            path = self.site/asset
            original = path.read_text()
            path.write_text(original.replace('production','offline'))
            with self.assertRaisesRegex(ValueError,'production'):
                release.pack(self.args)
            path.write_text(original)

    def test_changed_assets(self):
        self.stage()
        (self.folder/'site/index.html').write_text('extra')
        with self.assertRaisesRegex(ValueError,'Changed'):
            release.activate(self.folder,False)

    def test_private_files(self):
        (self.site/'.env').write_text('UNEXPECTED=1')
        with self.assertRaisesRegex(ValueError,'Unexpected'):
            release.pack(self.args)


if __name__ == '__main__':
    unittest.main()
