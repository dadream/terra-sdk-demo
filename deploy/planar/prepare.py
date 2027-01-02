"""Convert verified NZ parcel directories into the public read-only Terra registry."""
import hashlib
import json
import re
from pathlib import Path

def digest(b):
    return hashlib.sha256(b).hexdigest()

def check(test, msg):
    if not test:
        raise ValueError(msg)

def register(root, registry, batch, row):
    name = row["id"]
    check(re.fullmatch(re.escape(batch)+r"/pair-\d\d-\d\d", name), name)
    part = root/"data"/name
    check((part/".ok").read_text() == row["sha256"], "Wrong archive "+name)
    meta = json.loads((part/"georeference.json").read_text())
    check(meta["id"] == name and meta["bounds"] == row["bounds"] and
          meta["cells"] == row["cells"] and meta["crs"] == "EPSG:2193", name)
    short = meta["dataset_id"]
    check(short == "nz-"+batch[:2]+"-"+name.split("/")[1], short)
    folder = part/"terrain"
    sums = ""
    for ext in ("xml", "root", "data"):
        fn = "terrain."+ext
        with (folder/fn).open("rb") as file:
            sums += hashlib.file_digest(file, "sha256").hexdigest()+"  "+fn+"\n"
    (folder/"database.sha256").write_text(sums)
    availability = (folder/(short+".availability.json")).read_bytes()
    bootstrap = (folder/(short+".bootstrap.bin")).read_bytes()
    rev = short+"-"+digest(digest(sums.encode()).encode()+availability+bootstrap)[:16]
    mount = "/nz/"+name+"/terrain/"
    (registry/(rev+".conf")).write_text(
        f"terrain={mount}terrain\nsnapshot={mount}{short}\nrevision={rev}\ntexture=none\n")
    return dict(block=name[-5:], id=rev, bounds=row["bounds"], cells=row["cells"],
                low=round(meta["terrain"]["min_m"]), high=round(meta["terrain"]["max_m"]))

def main():
    root = Path.cwd()
    registry = root/"registry"
    registry.mkdir(exist_ok=False)
    cities = {}
    for batch, n, home in [("01-wellington",69,"03-05"),("02-queenstown",58,"04-04")]:
        city = batch[3:]
        src = root/"evidence"/batch
        data = (src/"dataset.json").read_bytes()
        check(digest(data) == json.loads((src/"report.json").read_text())["sha256"], batch)
        doc = json.loads(data)
        check(doc["crs"] == "EPSG:2193" and doc["terrain_step_m"] == 1 and
              doc["texture_step_m"] == .25 and len(doc["archives"]) == n, batch)
        parts = [register(root, registry, batch, r) for r in doc["archives"]]
        check(len(set(r["id"] for r in parts)) == n, "duplicate ID")
        preview = json.loads((src/"overview/index.json").read_text())
        check(preview["revision"] == doc["revision"], "wrong preview revision")
        images = []
        for key, entry in preview["entries"].items():
            if key.startswith("2/"):
                check(re.fullmatch(r"2/[0-3]/[0-3]", key) and
                      digest((src/("overview/"+key+".webp")).read_bytes()) == entry["sha256"], key)
                images.append(key)
        cities[city] = dict(batch=batch, home=home, parts=parts, images=images,
                            revision=doc["revision"], origin=doc["origin"],
                            area=doc["statistics"]["terrain_area_km2"],
                            sources=doc["attribution"])
    (root/"catalog.json").write_text(json.dumps(dict(crs="EPSG:2193", cities=cities))+"\n")
    print("Registered", sum(len(c["parts"]) for c in cities.values()), "planar releases")

if __name__ == "__main__":
    main()
