import unittest
from pathlib import Path
import struct
import activate
import probe


class TestGlobe(unittest.TestCase):
    def test_tunnel(self):
        current = (Path(__file__).resolve().parents[1]/'production/Tunnel.Caddyfile').read_text()
        alias = 'tgw-123456789abc'
        tunnel = activate.tunnel_config(current,alias)
        self.assertEqual(tunnel,activate.tunnel_config(tunnel,alias))
        self.assertEqual(tunnel.count('reverse_proxy td-api:8080'),1)
        self.assertEqual(tunnel.count('header_up -Cookie'),2)
        self.assertEqual(tunnel.count('header_up -Authorization'),2)
        self.assertLess(tunnel.index('td-api:8080'),tunnel.index(alias))
        self.assertEqual(tunnel.count('header_up Host'),1)
        with self.assertRaises(ValueError):
            activate.tunnel_config(tunnel,'https://example.test/')
        with self.assertRaises(ValueError):
            activate.tunnel_config(tunnel+tunnel,alias)

    def test_order_and_duplicates(self):
        samples = {(0,0,0):b'left',(0,1,0):b'right'}
        def mock(order):
            def read(path,batch):
                version, coords = batch
                parts = []
                for i in order:
                    b = samples[coords[i]]
                    parts.extend([struct.pack('<HHIII',i,200,len(b),0,0),bytes(4 if version==2 else 0),b])
                return b''.join(parts), {'content-type':f'application/vnd.terra.tiles-v{version}'}
            return read
        for v in (1,2):
            probe.compare_stream(mock([1,0]),'/images/',v,samples)
            with self.assertRaises(ValueError):
                probe.compare_stream(mock([1,1]),'/images/',v,samples)
