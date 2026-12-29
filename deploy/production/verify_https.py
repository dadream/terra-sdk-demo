"""One bounded anonymous check of a deployed HTTPS entry. Never follows redirects."""
import argparse
from http.client import HTTPSConnection, HTTPConnection
from ipaddress import IPv4Address
import json
import ssl

from install_edge import public_host


def read(connection, path, expected, origin):
    try:
        connection.request("GET", path, headers={"Origin": origin, "Connection": "close",
                           "X-Terra-Entry": "https", "X-Forwarded-Proto": "https"})
        res = connection.getresponse()
        body = res.read(2 * 1024 * 1024 + 1)
        if res.status != expected or len(body) > 2 * 1024 * 1024 or res.getheader("Set-Cookie"):
            raise ValueError(f"unexpected response for {path} (HTTP {res.status})")
        if path.startswith("/api/terrain/") and (res.getheader("Access-Control-Allow-Origin")
                or "no-store" not in res.getheader("Cache-Control", "")):
            raise ValueError("unexpected origin or cache policy for terrain jobs")
        return json.loads(body)
    finally:
        connection.close()


def verify(origin, http_ip=None):
    host = public_host(origin)
    context = ssl.create_default_context()

    def secure(path, status=200):
        return read(HTTPSConnection(host, timeout=8, context=context), path, status, origin)

    if secure("/api/terrain/v1/catalog").get("secure") is not True:
        raise ValueError("HTTPS is not trusted by the production API")
    if secure("/api/terrain/v1/jobs", 401)["error"]["code"] != "login":
        raise ValueError("anonymous tasks must require login")
    catalog = secure("/api/datasets/v1/catalog")
    if catalog.get("schema") != "terra.public-catalog.v1" or "job-" in json.dumps(catalog):
        raise ValueError("unexpected public data catalog")
    blue = secure("/terra/v1/imagery/blue-marble/manifest")
    if not blue["url_template"].startswith(origin + "/terra/v1/imagery/blue-marble/"):
        raise ValueError("unexpected imagery origin")
    if http_ip:
        ip = str(IPv4Address(http_ip))
        plain = read(HTTPConnection(ip, timeout=8), "/api/terrain/v1/jobs", 403, "http://" + ip)
        if plain["error"]["code"] != "https":
            raise ValueError("the HTTP entry must reject private operations")
    print("Verified HTTPS origin, public catalogs, imagery manifest and anonymous restrictions")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin", help="PUBLIC_ORIGIN")
    parser.add_argument("--http-ip", help="optional legacy HTTP entry to check")
    args = parser.parse_args()
    verify(args.origin, args.http_ip)
