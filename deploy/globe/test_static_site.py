import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import static_site


class StaticSite(TestCase):
    def setUp(self):
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.mount, self.slot = (Path(root.name)/name for name in ('live','candidate'))
        for site, version in [(self.mount, 'v0.2.0'), (self.slot, 'v0.2.2')]:
            (site/'assets').mkdir(parents=True)
            (site/'downloads').mkdir()
            (site/'index.html').write_text(version)
            info = dict(deployment='production', tag=version, globeDatasets={'glo90':'pin'})
            (site/'assets/release.json').write_text(json.dumps(info))
        (self.slot/'product.css').write_text('body {}')
        (self.mount/'downloads/old-source.tar.gz').write_bytes(b'old')
        groups, links = {}, []
        for product, kinds in [('sdk', ['web','npm','skills']), ('builder', ['builder','services','tools'])]:
            base = '/downloads/' if product == 'sdk' else '/downloads/builder/v0.2.2/'
            items = []
            for kind in kinds:
                file = 'terra-' + kind + '.tar.gz'
                url = base + file
                path = self.slot/url[1:]
                path.parent.mkdir(exist_ok=True, parents=True)
                path.write_bytes(kind.encode())
                links.append(f'<a href="{url}">')
                items.append(dict(kind=kind, file=file, url=url, bytes=len(kind),
                                  sha256=hashlib.sha256(kind.encode()).hexdigest()))
            groups[product] = dict(tag='v0.2.2', assets=items)
        (self.slot/'downloads/index.json').write_text(json.dumps(groups))
        (self.slot/'downloads/index.html').write_text(''.join(links))
        (self.slot/'manual.js').write_text('new-page')
        (self.slot/'showcase').mkdir()
        (self.slot/'showcase'/'index.html').write_text('gallery')
        (self.slot/'contact').mkdir()
        (self.slot/'contact'/'index.html').write_text('contact')
        self.old = static_site.inventory(self.mount)
        self.new = static_site.inventory(self.slot)

    def test_restore(self):
        inode = self.mount.stat().st_ino
        static_site.promote(self.mount, self.slot)
        self.assertEqual(self.mount.stat().st_ino, inode)
        self.assertEqual(static_site.inventory(self.mount), self.new)
        static_site.promote(self.mount, self.slot, rollback=True)
        self.assertEqual(static_site.inventory(self.mount), self.old)

    def test_bad_package(self):
        (self.slot/'downloads/terra-web.tar.gz').write_bytes(b'bad')
        with self.assertRaisesRegex(ValueError, 'Invalid archive'):
            static_site.promote(self.mount, self.slot)
        self.assertEqual(static_site.inventory(self.mount), self.old)

    def test_failure_mid_switch(self):
        real = static_site.exchange

        def fail(a,b):
            if a.name == 'downloads':
                raise OSError('injected')
            real(a,b)

        with patch.object(static_site, 'exchange', fail), self.assertRaisesRegex(OSError, 'injected'):
            static_site.promote(self.mount, self.slot)
        self.assertEqual(static_site.inventory(self.mount), self.old)
        self.assertEqual(static_site.inventory(self.slot), self.new)
