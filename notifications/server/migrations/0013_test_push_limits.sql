-- Temporary diagnostic only. No ticket, notice, or delivery changes.
CREATE TABLE IF NOT EXISTS notification_test_limits (
 installation_id TEXT PRIMARY KEY NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
 day INTEGER NOT NULL,
 attempts INTEGER NOT NULL CHECK(attempts BETWEEN 1 AND 3),
 last_at INTEGER NOT NULL
);
