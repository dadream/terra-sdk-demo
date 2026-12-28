"""No Docker, network, shell, production files or real images needed."""
import argparse
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import release
import switch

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

    def test_preview_route(self):
        name = 'tgw-0123456789ab'
        dataset = 'bj-glo90-07af3004cabdf400'
        enabled = switch.replace_routes(CADDY, name, dataset)
        self.assertIn('/datasets/' + dataset + '/*', enabled)
        self.assertIn('reverse_proxy ' + dataset + ':8080', enabled)
        self.assertIn('/datasets/globe/*', enabled)
        self.assertEqual(switch.replace_routes(enabled, name), switch.replace_routes(CADDY, name))
        with self.assertRaises(ValueError):
            switch.replace_routes(CADDY, name, 'globe')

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
