-- Isolated one-device personal pilot. No invitation or installation created.
CREATE TABLE personal_pilot_invitation (
 slot INTEGER PRIMARY KEY CHECK(slot=1),
 invite_hash TEXT NOT NULL CHECK(length(invite_hash)=64),
 expires_at INTEGER NOT NULL,
 consumed_id TEXT CHECK(consumed_id IS NULL OR length(consumed_id)=32)
);
