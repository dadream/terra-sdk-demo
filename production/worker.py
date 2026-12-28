"""One durable regional production slot. No HTTP listener or client-controlled CLI arguments."""
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import sqlite3
import struct
import subprocess
import threading
import time
import traceback
from urllib.request import build_opener, ProxyHandler
from zipfile import ZipFile, ZIP_STORED

ROOT = Path(os.environ.get("TERRAIN_ROOT", "/srv/terra-production")).resolve()
DB = ROOT / "state/jobs.sqlite"
ARTIFACTS = ROOT / "artifacts"
LABEL = "io.terra.regional"
TIMEOUT = 1800
ID = re.compile("[0-9a-f]{32}")
KEEP = 86400


def clock():
    return int(time.time())


def connect():
    db = sqlite3.connect(DB, isolation_level=None, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


@contextlib.contextmanager
def transaction(db):
    db.execute("BEGIN IMMEDIATE")
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def docker(*args):
    return subprocess.check_output(["sudo", "-n", "docker", *args], text=True, timeout=30).strip()


def owned(kind):
    names = docker("ps", "-a", "--filter", "label=" + LABEL + "=" + kind, "--format", "{{.Names}}")
    return {name for name in names.splitlines() if re.fullmatch("td-" + kind + "-[a-f0-9]{32}", name)}


def stop(kind, name):
    if name in owned(kind):
        docker("rm", "-f", name)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def inputs(path, rows):
    path.mkdir(parents=True, exist_ok=True)
    listing = path / "tileList.txt"
    manifest = path / "sources.jsonl"
    listing.write_text("".join(t["stem"] + "\n" for t in rows))
    manifest.write_text("".join(t["line"] + "\n" for t in rows))
    return {p.name: digest(p) for p in [listing, manifest]}


def claim(db):
    with transaction(db):
        if db.execute("SELECT 1 FROM jobs WHERE started IS NOT NULL AND finished IS NULL").fetchone():
            return None
        row = db.execute("""SELECT j.*,s.snapshot FROM jobs j JOIN selections s ON s.id=j.selection
                            WHERE j.status='queued' ORDER BY j.seq LIMIT 1""").fetchone()
        if row:
            db.execute("UPDATE jobs SET status='preparing', started=? WHERE id=?", (clock(), row["id"]))
        return row


class Cancelled(Exception):
    pass


def phase(db, job, status):
    changed = db.execute("UPDATE jobs SET status=? WHERE id=? AND status!='cancelling' AND finished IS NULL",
                         (status, job)).rowcount
    if not changed:
        raise Cancelled()


def check_job(db, job, deadline):
    if db.execute("SELECT status FROM jobs WHERE id=?", (job,)).fetchone()[0] == "cancelling":
        raise Cancelled()
    if time.monotonic() > deadline:
        raise TimeoutError()
    if shutil.disk_usage(ROOT).free < 4 * 1024**3:
        raise OSError("disk reserve")


def build_command(job, part, planar, step):
    require(ID.fullmatch(job), "invalid job")
    image = os.environ["BUILDER_IMAGE"]
    cmd = ["sudo", "-n", "docker", "run", "--rm", "--name", "td-b-" + job,
           "--label", LABEL + "=b", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
           "--cpus=1.5", "--pids-limit=128", "--memory=1400m", "--tmpfs", "/tmp:size=384m,exec",
           "-v", str(part / "inputs") + ":/input:ro", "-v", str(part / "output") + ":/output"]
    if step == "build":
        cmd += ["-v", str(ROOT / "cache") + ":/cache"]
    else:
        cmd += ["--network=none"]
    cmd += [image, "terrain", step]
    if step == "validate":
        return cmd + ["--input", "/output/release"]
    cmd += ["--input", "/input/tileList.txt", "--inventory", "/input/sources.jsonl"]
    if planar:
        cmd += ["--profile", "glo90-planar"]
    if step == "build":
        cmd += ["--workers", "1", "--patch-dim", "64" if planar else "128",
                "--header-cache", "/cache/headers.sqlite", "--output", "/output/release"]
        if not planar:
            cmd += ["--tolerance", "2"]
    return cmd


def execute(db, job, part, planar, step, deadline):
    check_job(db, job, deadline)
    with (ROOT / "logs" / (job + ".log")).open("ab") as log:
        log.write(f"\n{clock()} {part.name} {step}\n".encode())
        log.flush()
        with subprocess.Popen(build_command(job, part, planar, step), stdin=subprocess.DEVNULL,
                              stdout=log, stderr=log) as proc:
            try:
                while proc.poll() is None:
                    check_job(db, job, deadline)
                    time.sleep(0.5)
            finally:
                if proc.poll() is None:
                    try:
                        stop("b", "td-b-" + job)
                    finally:
                        if proc.poll() is None:
                            proc.terminate()
            require(proc.returncode == 0, "failed " + step)


def package(folder, metadata):
    bundle = folder / "partial.zip"
    with ZipFile(bundle, "x", compression=ZIP_STORED) as archive:
        archive.writestr("dataset.json", json.dumps(metadata, indent=2, ensure_ascii=False) + "\n")
        archive.writestr("README.txt", "Copernicus DEM GLO-90. © DLR e.V. 2010-2014 and © Airbus Defence "
                         "and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA. "
                         "All rights reserved.\nhttps://registry.opendata.aws/copernicus-dem/\n"
                         "Verify each parts/NN/release with terra-builder terrain validate --input PATH.\n"
                         "Only selected tiles have source coverage. Planar mapping is in georeference.json.\n")
        for source in sorted((folder / "inputs").iterdir()):
            archive.write(source, "inputs/" + source.name)
        for part in metadata["parts"]:
            prefix = part["path"]
            base = folder / prefix
            for directory in ("inputs", "output/release"):
                for path in sorted((base / directory).iterdir()):
                    require(path.is_file() and not path.is_symlink(), "unexpected release entry")
                    archive.write(path, prefix + "/" + path.parent.name + "/" + path.name)
    bundle.rename(folder / "terrain.zip")


def build(db, row):
    job = row["id"]
    require(ID.fullmatch(job), "invalid job")
    folder = ARTIFACTS / job
    folder.mkdir()
    deadline = time.monotonic() + TIMEOUT
    snapshot = json.loads(row["snapshot"])
    planar = row["mode"] == "planar"
    rows = snapshot["rows"]
    meta = dict(schema="terra.regional.v1", catalogVersion=snapshot["catalogVersion"], mode=row["mode"],
                inputs=inputs(folder / "inputs", rows), parts=[], builder=os.environ["BUILDER_IMAGE"])
    parts = db.execute("SELECT * FROM parts WHERE job=? ORDER BY ordinal", (job,)).fetchall()
    require(1 <= len(parts) <= 4 and 1 <= len(rows) <= 4, "invalid selection")
    for i, part in enumerate(parts):
        prefix = "parts/%02d" % (i + 1)
        base = folder / prefix
        tiles = json.loads(part["tiles"])
        hashes = inputs(base / "inputs", [t for t in rows if t["id"] in tiles])
        (base / "output").mkdir()
        execute(db, job, base, planar, "inspect", deadline)
        phase(db, job, "building")
        execute(db, job, base, planar, "build", deadline)
        meta["parts"].append(dict(path=prefix, tileIds=tiles, inputs=hashes))
    phase(db, job, "validating")
    for part in meta["parts"]:
        base = folder / part["path"]
        execute(db, job, base, planar, "validate", deadline)
        result = base / "output/release"
        report = json.loads((result / "report.json").read_text())
        require(report["patch_dim"] == (64 if planar else 128) and
                report["input"]["sha256"] == part["inputs"]["tileList.txt"] and
                report["input"]["manifest_sha256"] == part["inputs"]["sources.jsonl"], "input drift")
        part["revision"] = report["content_revision"]
        part["checksums"] = digest(result / "SHA256SUMS")
    phase(db, job, "packaging")
    package(folder, meta)
    archive = folder / "terrain.zip"
    checksum = digest(archive)
    check_job(db, job, deadline)
    with transaction(db):
        phase(db, job, "succeeded")
        at = clock()
        for i, part in enumerate(meta["parts"]):
            db.execute("UPDATE parts SET revision=? WHERE job=? AND ordinal=?", (part["revision"], job, i))
        db.execute("UPDATE parts SET pub=?,state='starting',touched=? WHERE job=? AND ordinal=0",
                   (secrets.token_hex(16), at, job))
        db.execute("UPDATE jobs SET finished=?,expires=?,sha256=?,bytes=? WHERE id=?",
                   (at, at + KEEP, checksum, archive.stat().st_size, job))
    print("job complete", job, archive.stat().st_size, flush=True)


def terminate(db, job, message):
    stop("b", "td-b-" + job)
    with transaction(db):
        db.execute("""UPDATE jobs SET status=CASE WHEN status='cancelling' THEN 'cancelled' ELSE 'failed' END,
                       error=CASE WHEN status='cancelling' THEN NULL ELSE ? END,finished=?
                       WHERE id=? AND finished IS NULL""", (message, clock(), job))


def producer():
    with contextlib.closing(connect()) as db:
        # Reap only containers from this worker's label before releasing an interrupted slot.
        for name in owned("b"):
            stop("b", name)
        for row in db.execute("SELECT id FROM jobs WHERE started IS NOT NULL AND finished IS NULL").fetchall():
            terminate(db, row["id"], "执行器已重启，请重新提交本次任务")
        while True:
            row = claim(db)
            if not row:
                time.sleep(1)
                continue
            try:
                build(db, row)
            except Exception as error:
                job = row["id"]
                if not isinstance(error, Cancelled):
                    print("production failed", job, type(error).__name__, flush=True)
                    traceback.print_exc()
                log = ROOT / "logs" / (job + ".log")
                message = "构建或校验失败，请稍后重试"
                if isinstance(error, TimeoutError):
                    message = "生产超时，请缩小选区"
                elif log.exists() and b"SOURCE_CHANGED" in log.read_bytes()[-8192:]:
                    message = "源数据版本已更新，请等待目录刷新后重新选择"
                elif isinstance(error, OSError):
                    message = "生产资源不足，请稍后重试"
                terminate(db, job, message)


def verify_service(address, dataset, directory, planar):
    opener = build_opener(ProxyHandler({}))
    prefix = "http://" + address + ":8080/terra/v1/datasets/" + dataset + "/"

    def fetch(path):
        with opener.open(prefix + path, timeout=4) as response:
            return response.read()

    for attempt in range(20):
        try:
            manifest = json.loads(fetch("manifest"))
            break
        except OSError:
            if attempt == 19:
                raise
            time.sleep(0.3)
    report = json.loads((directory / "report.json").read_text())
    transform = manifest["transform"]
    require(manifest["dataset_id"] == dataset and manifest["patch_dim"] == report["patch_dim"]
            and transform["kind"] == ("planar" if planar else "cylindrical")
            and transform["root_count"] == (1 if planar else 8)
            and manifest["availability"]["data_max_level"] == report["availability"]["data_max_level"],
            "preview metadata mismatch")
    if planar:
        require(transform["bounds"] == report["bounds"] and
                fetch("textures/relief") == (directory / "relief.png").read_bytes(), "preview relief mismatch")
    # Compare representative native responses to Builder's verified bootstrap, byte for byte.
    pack = next(directory.glob("*.bootstrap.bin")).read_bytes()
    require(pack[:4] == b"TBT1", "invalid bootstrap")
    offset, seen = 8, set()
    for _ in range(struct.unpack_from("<I", pack, 4)[0]):
        kind, _, i, j, k, size = struct.unpack_from("<BBiiiI", pack, offset)
        offset += 18
        if size and kind not in seen:
            route = "roots/" if kind == 1 else "patches/"
            require(fetch(route + f"{i}/{j}/{k}") == pack[offset:offset + size], "preview record mismatch")
            seen.add(kind)
        offset += size
    require(1 in seen and (2 in seen or not report["availability"]["detail_patch_count"]), "preview incomplete")


def start_preview(row):
    pub = row["pub"]
    require(ID.fullmatch(pub) and ID.fullmatch(row["job"]) and 0 <= row["ordinal"] < 4, "invalid part")
    folder = ARTIFACTS / row["job"]
    directory = folder / ("parts/%02d/output/release" % (row["ordinal"] + 1))
    require(not directory.is_symlink() and directory.resolve() == directory, "invalid release")
    require(digest(folder / "terrain.zip") == row["sha256"], "archive changed")
    with ZipFile(folder / "terrain.zip") as archive:
        meta = json.loads(archive.read("dataset.json"))
        part = meta["parts"][row["ordinal"]]
        require(part["revision"] == row["revision"] and part["checksums"] == digest(directory / "SHA256SUMS"),
                "release changed")
    for line in (directory / "SHA256SUMS").read_text().splitlines():
        checksum, name = line.split()
        require(Path(name).name == name and not (directory / name).is_symlink() and
                digest(directory / name) == checksum, "invalid file")
    name = "td-p-" + pub
    dataset = "job-" + pub
    planar = row["mode"] == "planar"
    args = ["run", "-d", "--name", name, "--label", LABEL + "=p", "--network", "terra_regional",
            "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--memory=240m",
            "--pids-limit=48", "--cpus=0.6", "-v", str(directory) + ":/data:ro", os.environ["SERVER_IMAGE"],
            "--terrain", "/data/terrain", "--dataset-id", dataset, "--bind", "0.0.0.0", "--port", "8080",
            "--workers", "1", "--max-level", "30", "--prefix-closed"]
    if planar:
        args.extend(["--texture-id", "relief", "--texture-kind", "planar-single", "--texture-file",
                     "/data/relief.png", "--texture-template", "/terra/v1/datasets/" + dataset + "/textures/relief",
                     "--texture-level-offset", "0", "--texture-max-level", "0"])
    docker(*args)
    address = docker("inspect", "--format", "{{.NetworkSettings.Networks.terra_regional.IPAddress}}", name)
    verify_service(address, dataset, directory, planar)


def reconcile(db, sweep):
    at = clock()
    db.execute("UPDATE parts SET state='expired' WHERE state!='expired' AND job IN "
               "(SELECT id FROM jobs WHERE expires<=?)", (at,))
    db.execute("UPDATE parts SET state='sleeping' WHERE state='ready' AND touched<=?", (at - 600,))
    rows = db.execute("""SELECT p.*,j.mode,j.sha256 FROM parts p JOIN jobs j ON p.job=j.id
                         WHERE p.state IN ('starting','ready') AND j.expires>?
                         ORDER BY p.touched DESC, p.state='starting' DESC, j.seq DESC, p.ordinal""", (at,)).fetchall()
    for row in rows[2:]:
        db.execute("UPDATE parts SET state='sleeping' WHERE pub=? AND state IN ('starting','ready')",
                   (row["pub"],))
    wanted = {"td-p-" + p["pub"] for p in rows[:2] if p["state"] == "ready"}
    running = set(wanted)
    if sweep or any(row["state"] == "starting" for row in rows):
        running = set(docker("ps", "--filter", "label=" + LABEL + "=p", "--format", "{{.Names}}").splitlines())
        for unused in owned("p") - (wanted & running):
            stop("p", unused)
    for row in rows[:2]:
        name = "td-p-" + row["pub"]
        if row["state"] == "ready":
            if name not in running:
                db.execute("UPDATE parts SET state='sleeping' WHERE pub=? AND state='ready'", (row["pub"],))
            continue
        try:
            start_preview(row)
            changed = db.execute("UPDATE parts SET state='ready',touched=? WHERE pub=? AND state='starting'",
                                 (clock(), row["pub"])).rowcount
            if not changed:
                stop("p", name)
        except Exception:
            traceback.print_exc()
            stop("p", name)
            db.execute("UPDATE parts SET state='failed' WHERE pub=? AND state='starting'", (row["pub"],))
    if not sweep:
        return
    for row in db.execute("""SELECT id FROM jobs WHERE cleaned=0 AND
            (expires<=? OR (status IN ('failed','cancelled') AND finished<=?))""", (at - 60, at - 60)).fetchall():
        job = row["id"]
        require(ID.fullmatch(job), "invalid cleanup id")
        folder = ARTIFACTS / job
        if folder.exists():
            shutil.rmtree(folder)
        db.execute("UPDATE jobs SET cleaned=1 WHERE id=?", (job,))
    db.execute("DELETE FROM sessions WHERE expires<=?", (at,))
    db.execute("DELETE FROM selections WHERE created<=? AND NOT EXISTS "
               "(SELECT 1 FROM jobs WHERE selection=selections.id)", (at - KEEP,))
    for log in (ROOT / "logs").glob("*.log"):
        if ID.fullmatch(log.stem) and log.stat().st_mtime < at - 7 * KEEP:
            log.unlink()


def main():
    os.umask(0o077)
    for key in ("BUILDER_IMAGE", "SERVER_IMAGE"):
        require(re.fullmatch(r"sha256:[0-9a-f]{64}", os.environ[key]), "expected immutable image identifier")
    with (ROOT / "worker.lock").open("a") as lock, contextlib.closing(connect()) as db:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        db.execute("SELECT id FROM jobs LIMIT 1")
        worker = threading.Thread(target=producer, daemon=True)
        worker.start()
        next_sweep = 0
        last_active = None
        while worker.is_alive():
            active = tuple(db.execute("SELECT pub,state FROM parts WHERE state IN ('starting','ready') ORDER BY pub"))
            sweep = active != last_active or bool(active and clock() >= next_sweep) or clock() >= next_sweep + 30
            last_active = active
            reconcile(db, sweep)
            if sweep:
                next_sweep = clock() + 30
            time.sleep(2)
        raise RuntimeError("worker stopped")


if __name__ == "__main__":
    main()
