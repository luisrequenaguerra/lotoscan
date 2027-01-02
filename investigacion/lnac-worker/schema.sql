CREATE TABLE IF NOT EXISTS control (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS observations (
 scheduled_at TEXT PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT,
 mode TEXT NOT NULL, status TEXT NOT NULL, details TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS snapshots (
 kind TEXT NOT NULL, sha TEXT NOT NULL, first_seen TEXT NOT NULL,
 bytes INTEGER NOT NULL, raw TEXT, PRIMARY KEY(kind,sha)
);
