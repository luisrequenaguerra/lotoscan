-- Isolated one-device Web Push experiment. No ticket data.
CREATE TABLE push_lab_trial (
 slot INTEGER PRIMARY KEY CHECK(slot=1),
 id TEXT NOT NULL UNIQUE,
 invite_hash TEXT NOT NULL,
 public_key TEXT NOT NULL,
 private_cipher TEXT NOT NULL,
 subscription_cipher TEXT,
 expires_at INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('invited','enrolled','claimed','finished'))
);
