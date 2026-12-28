"""Offline scheduler regressions using the schema shared with the Node API."""
import sqlite3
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
        override = patch.multiple(worker, DB=folder / "queue.sqlite", ARTIFACTS=folder)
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

    def test_sleep_and_expiry(self):
        job = worker.claim(self.db)["id"]
        self.db.execute("UPDATE jobs SET status='succeeded', finished=1, expires=? WHERE id=?",
                        (worker.clock() + 500, job))
        self.db.execute("INSERT INTO parts VALUES(?,0,'[]','revision',?,'ready',1)", (job, "a" * 32))
        worker.reconcile(self.db, False)
        self.assertEqual(self.db.execute("SELECT state FROM parts").fetchone()[0], "sleeping")
        self.db.execute("UPDATE jobs SET expires=1 WHERE id=?", (job,))
        worker.reconcile(self.db, False)
        self.assertEqual(self.db.execute("SELECT state FROM parts").fetchone()[0], "expired")


if __name__ == "__main__":
    main()
