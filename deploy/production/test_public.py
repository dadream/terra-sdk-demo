"""No DNS, external services, Docker or live account is required."""
import json
import unittest
from unittest.mock import patch

import install_edge
import verify_https


ORIGIN = "https://maps.example.test"
EDGE = """{
    admin off
}
(terra_routes) {
    # BEGIN terra-gateway
    handle /__local/* {
        respond "" 404
    }
    # END terra-gateway
}
http://{$TERRA_LIGHTHOUSE_IP} {
    import terra_routes
}
independent.example.test {
    respond "separate"
}
"""


class PublicOrigin(unittest.TestCase):
    def test_routes(self):
        original = install_edge.config(EDGE)
        self.assertNotIn("maps.example.test", original)
        candidate = install_edge.config(original, ORIGIN)
        self.assertEqual(candidate, install_edge.config(candidate, ORIGIN))
        self.assertEqual(candidate, install_edge.config(candidate))
        self.assertLess(candidate.index("@production"), candidate.index("# BEGIN terra-gateway"))
        self.assertIn("/terra/v1/imagery/job-*", candidate)
        self.assertEqual(candidate.count("request_header X-Terra-Client {remote_host}"), 1)
        self.assertIn("request_header X-Terra-Entry {scheme}", candidate)
        self.assertIn("independent.example.test", candidate)
        self.assertEqual(candidate.count("import terra_routes"), 2)
        self.assertEqual(candidate.count("maps.example.test"), 1)

    def test_wildcard_cors_belongs_only_to_public_routes(self):
        old = EDGE.replace("(terra_routes) {", """(terra_routes) {
    handle @preflight {
        header Access-Control-Allow-Origin "*"
    }
    header {
        Access-Control-Allow-Origin "*"
        -Server
    }""")
        candidate = install_edge.config(old, ORIGIN)
        self.assertIn("@terra_public not path /api/terrain/v1/* /terra/v1/datasets/job-* /terra/v1/imagery/job-*", candidate)
        self.assertIn('header @terra_public Access-Control-Allow-Origin "*"', candidate)
        self.assertEqual(candidate.count('Access-Control-Allow-Origin "*"'), 1)
        self.assertEqual(install_edge.config(candidate, ORIGIN), candidate)

    def test_reject_wrong_hosts_and_changed_layout(self):
        for bad in ["https://example", "https://127.0.0.1", "http://maps.example.test", ORIGIN + "/",
                    ORIGIN + ":443", ORIGIN + "\nother.test", "https://a@maps.example.test"]:
            with self.assertRaises(ValueError):
                install_edge.config(EDGE, bad)
        for changed in [EDGE + EDGE, EDGE + "\nmaps.example.test { respond 403 }",
                        EDGE.replace("admin off", "auto_https off"),
                        EDGE.replace("# BEGIN terra-gateway", "request_header X-Terra-Client value\n    # BEGIN terra-gateway")]:
            with self.assertRaises(ValueError):
                install_edge.config(changed, ORIGIN)

    def test_public_probe_closes_all_connections_even_on_error(self):
        responses = [(200, {"secure": True}), (401, {"error": {"code": "login"}}),
                     (200, {"schema": "terra.public-catalog.v1"}),
                     (200, {"url_template": ORIGIN + "/terra/v1/imagery/blue-marble/{z}.jpg"}),
                     (403, {"error": {"code": "https"}}),
                     (302, {})]
        closed = []

        class Connection:
            def __init__(self, host, timeout, **kw):
                self.status, self.body = responses.pop(0)
                self.host = host

            def request(self, method, path, headers):
                assert method == "GET" and "Cookie" not in headers and headers["Connection"] == "close"

            def getresponse(self):
                return self

            def getheader(self, name, default=None):
                return "private, no-store" if name == "Cache-Control" else default

            def read(self, maximum):
                return json.dumps(self.body).encode()[:maximum]

            def close(self):
                closed.append(self.host)

        with patch.object(verify_https, "HTTPSConnection", Connection), patch.object(verify_https, "HTTPConnection", Connection):
            verify_https.verify(ORIGIN, "192.0.2.1")
            self.assertEqual(closed, ["maps.example.test"] * 4 + ["192.0.2.1"])
            with self.assertRaises(ValueError):
                verify_https.verify(ORIGIN)
            self.assertEqual(len(closed), 6)
