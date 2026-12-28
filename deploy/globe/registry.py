"""Build a new public registry matching the pinned site and read-only Compose mounts."""
import json
from pathlib import Path
import re
import sys


def configured(env, root):
    def revision(name, kind):
        value = env[name]
        if not re.fullmatch("img-[0-9a-f]{24}" if kind == "image" else "[0-9a-f]{16}", value):
            raise ValueError("invalid revision for " + name)
        return value if kind == "image" else "globe-" + value

    srtm = revision("TERRA_SRTM_REVISION", "terrain")
    glo90 = revision("TERRA_GLO90_REVISION", "terrain")
    blue = revision("TERRA_BLUE_MARBLE_REVISION", "image")
    site = json.loads((Path(env["SITE_DIR"]) / "assets/release.json").read_text())
    if site["globeDatasets"] != dict(srtm=srtm, glo90=glo90, blueMarble=blue):
        raise ValueError("site revisions do not match service configuration")
    terrains = [dict(id=srtm, alias="globe", snapshot="/snapshot/globe", database="/srtm/global_srtm_tol2"),
                dict(id=glo90, snapshot="/glo90/globe")]
    layers = [dict(id="blue-marble", dir="/blue", revision=blue)]
    for name in ("BLUE_PACK", "PS_PACK"):
        meta = json.loads((Path(env[name]) / "imagery.json").read_text())
        if name == "BLUE_PACK":
            if (meta["id"], meta["revision"]) != ("blue-marble", blue):
                raise ValueError("wrong Blue Marble release")
        else:
            if meta["id"] != "ps-1k" or not re.fullmatch("img-[0-9a-f]{24}", meta["revision"]):
                raise ValueError("wrong planar example")
            layers.append(dict(id="ps-1k", dir="/ps", revision=meta["revision"]))
    for source in ("SRTM", "GLO90", "BLUE_MARBLE"):
        name = "TERRA_" + source + "_PREVIOUS_REVISION"
        if not env.get(name):
            continue
        if source == "BLUE_MARBLE":
            old = revision(name, "image")
            if old == blue:
                raise ValueError("repeated imagery revision")
            layers[0]["previous"] = dict(dir="/previous/blue", revision=old)
        else:
            old = revision(name, "terrain")
            item = dict(id=old, snapshot="/previous/" + source.lower() + "/globe")
            if source == "SRTM":
                item["database"] = "/previous/srtm/global_srtm_tol2"
            terrains.append(item)
    if len({item["id"] for item in terrains}) != len(terrains):
        raise ValueError("repeated terrain revision")
    root.mkdir(mode=0o700, parents=True, exist_ok=False)
    for item in terrains:
        prefix = item.get("database", str(Path(item["snapshot"]).parent / "terrain"))
        (root / (item["id"] + ".conf")).write_text(
            f"terrain={prefix}\nsnapshot={item['snapshot']}\nrevision={item['id']}\ntexture=blue-marble\n")
    (root / "datasets.json").write_text(json.dumps(dict(terrain=terrains, imagery=layers), indent=2) + "\n")


if __name__ == "__main__":
    import os
    if len(sys.argv) != 1:
        raise SystemExit("Set paths and revisions in the deployment environment")
    configured(os.environ, Path(os.environ["PUBLIC_REGISTRY"]))
