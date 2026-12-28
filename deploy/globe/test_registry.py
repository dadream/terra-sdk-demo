"""Public registries never derive sources from personal jobs or HTTP input."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import registry


class RegistryTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.output = self.root / 'registry'
        self.env = dict(SITE_DIR=str(self.root), TERRA_SRTM_REVISION='a'*16,
                        TERRA_GLO90_REVISION='b'*16, TERRA_BLUE_MARBLE_REVISION='img-'+'c'*24)
        (self.root / 'assets').mkdir()
        (self.root / 'assets/release.json').write_text(json.dumps(dict(
            globeDatasets=dict(srtm='globe-'+'a'*16, glo90='globe-'+'b'*16, blueMarble='img-'+'c'*24))))
        for key, layer, revision in [('PS_PACK','ps-1k','img-'+'d'*24),
                                     ('BLUE_PACK','blue-marble','img-'+'c'*24)]:
            folder = self.root / layer
            folder.mkdir()
            (folder/'imagery.json').write_text(json.dumps(dict(id=layer, revision=revision)))
            self.env[key] = str(folder)

    def test_joint_config_and_retained_revisions(self):
        self.env.update(TERRA_SRTM_PREVIOUS_REVISION='1'*16, TERRA_GLO90_PREVIOUS_REVISION='2'*16,
                        TERRA_BLUE_MARBLE_PREVIOUS_REVISION='img-'+'3'*24)
        registry.configured(self.env, self.output)
        manifest = json.loads((self.output/'datasets.json').read_text())
        self.assertEqual(len(manifest['terrain']), 4)
        self.assertEqual([layer['id'] for layer in manifest['imagery']], ['blue-marble','ps-1k'])
        self.assertEqual(manifest['imagery'][0]['previous']['revision'], 'img-'+'3'*24)
        for terrain in manifest['terrain']:
            conf = (self.output / (terrain['id']+'.conf')).read_text().splitlines()
            self.assertIn('revision='+terrain['id'],conf)
            self.assertIn('snapshot='+terrain['snapshot'],conf)
        with self.assertRaises(FileExistsError):
            registry.configured(self.env, self.output)

    def test_wrong_revision_or_private_mount_rejected_before_install(self):
        for change in [dict(TERRA_SRTM_REVISION='f'*16), dict(TERRA_GLO90_PREVIOUS_REVISION='b'*16)]:
            with self.assertRaises(ValueError):
                registry.configured({**self.env, **change}, self.output)
        (self.root/'ps-1k/imagery.json').write_text(json.dumps(dict(id='job-'+'a'*32, revision='img-'+'d'*24)))
        with self.assertRaises(ValueError):
            registry.configured(self.env, self.output)
        self.assertFalse(self.output.exists())
