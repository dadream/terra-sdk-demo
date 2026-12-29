"""Print an edge candidate without changing the live host or certificate store."""
import argparse
from pathlib import Path
import re
import sys


def public_host(origin):
    """One DNS virtual host on standard TLS, without Caddy directives or aliases."""
    label = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    match = re.fullmatch(rf"https://((?:{label}\.)+[a-z][a-z0-9-]{{0,61}}[a-z0-9])", origin)
    if not match or len(match[1]) > 253:
        raise ValueError("expected https:// followed by a lowercase public DNS name")
    return match[1]


def config(text, public_origin=None):
    marker = "# BEGIN terra-production"
    anchor = "# BEGIN terra-gateway"
    root = "(terra_routes) {"
    fragment = Path(__file__).with_name("Edge.Caddyfile").read_text().rstrip()
    if text.count(anchor) != 1 or text.count(root) != 1 or text.index(root) > text.index(anchor):
        raise ValueError("unknown edge layout")
    if marker in text:
        if text.count(marker) != 1 or fragment not in text or text.index(marker) > text.index(anchor):
            raise ValueError("review custom terrain production routes before updating")
    else:
        offset = text.rfind("\n", 0, text.index(anchor)) + 1
        text = text[:offset] + fragment + "\n\n" + text[offset:]
    if public_origin is None:
        return text

    host = public_host(public_origin)
    if re.search(r"(?m)^\s*auto_https\s+(off|disable_certs)\b", text):
        raise ValueError("automatic TLS disabled, review the existing certificate configuration")
    # The legacy outer header block is deferred because it also removes
    # Server. Exclude account and preview URLs at the source, including
    # OPTIONS, instead of depending on nested header deletion order.
    start = text.index(root)
    end = text.index("\n}", start)
    snippet = text[start:end]
    wildcard = r'(?m)^[ \t]+Access-Control-Allow-Origin[ \t]+"\*"[ \t]*\n'
    if re.search(wildcard, snippet):
        paths = re.search(r"(?m)^    @production path (.+)$", fragment)[1]
        snippet = re.sub(wildcard, "", snippet)
        snippet = re.sub(r'(?m)^[ \t]+header Access-Control-Allow-Origin "\*"[ \t]*\n', "", snippet)
        scoped = f'    @terra_public not path {paths}\n    header @terra_public Access-Control-Allow-Origin "*"'
        text = text[:start] + snippet.replace(root, root + "\n" + scoped) + text[end:]
    # Keep the trusted edge markers outside the switchable gateway block, so
    # subsequent public dataset rollouts retain per-client accounting.
    headers = ("    request_header X-Terra-Entry {scheme}\n"
               "    request_header X-Terra-Client {remote_host}")
    if headers not in text:
        if re.search(r"(?im)^\s*request_header\s+[-+]?x-terra-(entry|client)\b", text):
            raise ValueError("review custom edge header rules")
        text = text.replace(root, root + "\n" + headers)
    site = rf"(?m)^(?:https://)?{re.escape(host)}\s*\{{\s*import terra_routes\s*\}}\s*$"
    if not re.search(site, text):
        if host in text:
            raise ValueError("review the existing virtual host before enabling HTTPS")
        text = text.rstrip() + "\n\n" + host + " {\n    import terra_routes\n}\n"
    return text


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--public-origin", help="exact PUBLIC_ORIGIN to enable the secondary HTTPS entry")
    args = parser.parse_args()
    sys.stdout.write(config(args.file.read_text(), args.public_origin))
