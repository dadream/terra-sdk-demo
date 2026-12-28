PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(
    id TEXT PRIMARY KEY, username TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
    email TEXT, phone TEXT, salt TEXT NOT NULL, password_hash TEXT NOT NULL,
    created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
    digest TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS selections(
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    version TEXT NOT NULL, snapshot TEXT NOT NULL, created INTEGER NOT NULL,
    UNIQUE(id,owner)
);
CREATE TABLE IF NOT EXISTS jobs(
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, owner TEXT NOT NULL,
    selection TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('globe','planar')),
    request_key TEXT NOT NULL, retry_of TEXT,
    status TEXT NOT NULL, created INTEGER NOT NULL, started INTEGER, finished INTEGER,
    expires INTEGER, bytes INTEGER, sha256 TEXT, error TEXT, cleaned INTEGER DEFAULT 0,
    UNIQUE(owner,request_key),
    FOREIGN KEY(selection,owner) REFERENCES selections(id,owner) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS user_jobs ON jobs(owner,seq);
CREATE INDEX IF NOT EXISTS fifo ON jobs(status,seq);
CREATE UNIQUE INDEX IF NOT EXISTS one_running ON jobs((1))
 WHERE status IN ('preparing','building','validating','packaging','cancelling');
CREATE TABLE IF NOT EXISTS parts(
    job TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, ordinal INTEGER NOT NULL,
    tiles TEXT NOT NULL, revision TEXT, pub TEXT UNIQUE, state TEXT NOT NULL DEFAULT 'unpublished',
    touched INTEGER, PRIMARY KEY(job,ordinal)
);
-- One active share per private preview. Revoking or replacing a link removes
-- its read-only sessions without affecting the owner's login or download.
CREATE TABLE IF NOT EXISTS shares(
    pub TEXT PRIMARY KEY NOT NULL REFERENCES parts(pub) ON DELETE CASCADE,
    digest TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS share_expiry ON shares(expires);
CREATE TABLE IF NOT EXISTS share_sessions(
    digest TEXT PRIMARY KEY, share_digest TEXT NOT NULL REFERENCES shares(digest) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS share_grants ON share_sessions(share_digest);
-- An older worker or API may still change the part directly during rollback.
-- A new preview ID must never inherit an old link or its browser grants.
CREATE TRIGGER IF NOT EXISTS invalidate_part_shares AFTER UPDATE OF pub,state ON parts
WHEN OLD.pub IS NOT NULL AND (NEW.pub IS NOT OLD.pub OR NEW.state IN ('revoked','expired'))
BEGIN
    DELETE FROM shares WHERE pub=OLD.pub;
END;
