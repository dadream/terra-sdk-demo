"""Offline scheduler regressions using the schema shared with the Node API."""
import sqlite3
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch

import worker


class Queue(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        folder = Path(tmp.name)
        for name in ("terrain", "packs", "imagery"):
            (folder / name).mkdir()
        override = patch.multiple(worker, DB=folder / "queue.sqlite", ARTIFACTS=folder, ROOT=folder,
                                  TERRAIN_REGISTRY=folder / "terrain", IMAGERY_REGISTRY=folder / "packs",
                                  IMAGERY=folder / "imagery")
        override.start()
        self.addCleanup(override.stop)
        self.db = worker.connect()
        self.addCleanup(self.db.close)
        self.db.executescript(Path(__file__).with_name("schema.sql").read_text())
        for i in range(10):
            user = str(i)
            self.db.execute("INSERT INTO users VALUES(?,?,?,NULL,NULL,'salt','hash',1)", (user, user, user))
            self.db.execute("INSERT INTO selections VALUES(?,?,'v','{}',1)", (user, user))
            self.db.execute("""INSERT INTO jobs(id,owner,selection,request_key,mode,status,created)
                            VALUES(?,?,?,'key','globe','queued',1)""", (f"{i:032x}", user, user))

    def test_parallel_claims_obey_fifo_and_exclusive_slot(self):
        def competing(_):
            conn = worker.connect()
            try:
                return worker.claim(conn)
            finally:
                conn.close()

        with ThreadPoolExecutor(max_workers=4) as pool:
            for i in range(10):
                rows = [row for row in pool.map(competing, range(4)) if row]
                self.assertEqual(len(rows), 1)
                self.assertEqual(rows[0]["owner"], str(i))
                job = rows[0]["id"]
                worker.phase(self.db, job, "building")
                self.assertIsNone(worker.claim(self.db))
                self.db.execute("UPDATE jobs SET status='succeeded', finished=2 WHERE id=?", (job,))
        self.assertIsNone(worker.claim(self.db))

    def test_cancelled_slot_cannot_publish(self):
        job = worker.claim(self.db)["id"]
        self.db.execute("UPDATE jobs SET status='cancelling' WHERE id=?", (job,))
        with self.assertRaises(worker.Cancelled):
            worker.phase(self.db, job, "succeeded")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE jobs SET status='building' WHERE seq=2")
        with patch.object(worker, "stop") as stop:
            worker.terminate(self.db, job, "interrupted")
            stop.assert_called_once_with("b", "td-b-" + job)
        self.assertEqual(worker.claim(self.db)["owner"], "1")

    def preview(self, index, state="starting"):
        job, pub = f"{index:032x}", f"{index + 100:032x}"
        self.db.execute("UPDATE jobs SET status='succeeded', finished=1, expires=? WHERE id=?",
                        (worker.clock() + 500, job))
        self.db.execute("INSERT INTO parts VALUES(?,0,'[]','revision',?,?,1)", (job, pub, state))
        return job, pub

    @staticmethod
    def register(row):
        worker.publish_file(worker.TERRAIN_REGISTRY / ("job-" + row["pub"] + ".conf"), "verified")

    def test_no_eviction_and_pack_isolation(self):
        ids = [self.preview(i) for i in range(4)]
        for job, _ in ids[:2]:
            directory = worker.IMAGERY / job / "01"
            directory.mkdir(parents=True)
            (directory / "imagery.json").write_text(json.dumps({"revision": "img-" + "d" * 24}))
        with patch.object(worker, "register_terrain", side_effect=self.register) as start:
            worker.reconcile(self.db, False)
            worker.reconcile(self.db, True)
            self.assertEqual(start.call_count, 4)
        self.assertEqual(self.db.execute("SELECT count(*) FROM parts WHERE state='ready'").fetchone()[0], 4)
        registry = worker.IMAGERY_REGISTRY / "datasets.json"
        self.assertEqual([p["id"] for p in json.loads(registry.read_text())["imagery"]],
                         ["job-" + pub for job, pub in ids[:2]])
        self.db.execute("UPDATE jobs SET expires=1 WHERE id=?", (ids[0][0],))
        self.db.execute("UPDATE parts SET state='revoked' WHERE pub=?", (ids[1][1],))
        worker.reconcile(self.db, False)
        self.assertEqual(json.loads(registry.read_text())["imagery"], [])
        self.assertEqual(len(list(worker.TERRAIN_REGISTRY.glob("*.conf"))), 2)
        self.assertEqual(self.db.execute("SELECT state FROM parts WHERE job=?", (ids[0][0],)).fetchone()[0], "expired")

    def test_lazy_and_revoke_during_registration(self):
        self.preview(0, "sleeping")
        self.preview(1)
        def revoke(row):
            self.register(row)
            self.db.execute("UPDATE parts SET state='revoked' WHERE pub=?", (row["pub"],))
        with patch.object(worker, "register_terrain", side_effect=revoke) as start:
            worker.reconcile(self.db, False)
            self.assertEqual(start.call_count, 1)
        self.assertEqual(list(worker.TERRAIN_REGISTRY.glob("*.conf")), [])
        self.assertEqual([r[0] for r in self.db.execute("SELECT state FROM parts ORDER BY job")],
                         ["sleeping", "revoked"])


if __name__ == "__main__":
    main()
