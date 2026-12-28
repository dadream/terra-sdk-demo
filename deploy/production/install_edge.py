"""Prepare an edge configuration without replacing the gateway or other virtual hosts."""
import sys
from pathlib import Path


def config(text):
    marker = "# BEGIN terra-production"
    anchor = "# BEGIN terra-gateway"
    fragment = Path(__file__).with_name("Edge.Caddyfile").read_text().rstrip()
    if text.count(anchor) != 1 or text.count("(terra_routes) {") != 1:
        raise ValueError("unknown edge layout")
    if marker in text:
        if fragment not in text:
            raise ValueError("review custom terrain production routes before updating")
        return text
    offset = text.rfind("\n", 0, text.index(anchor)) + 1
    return text[:offset] + fragment + "\n\n" + text[offset:]


if __name__ == "__main__":
    sys.stdout.write(config(Path(sys.argv[1]).read_text()))
