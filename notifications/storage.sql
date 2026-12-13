-- Experimental D1 schema. Apply only to an isolated test database.
-- D1 enforces foreign keys automatically; local SQLite tests enable them.
CREATE TABLE installations (
  id TEXT PRIMARY KEY NOT NULL,
  credential_hash TEXT NOT NULL,
  platform TEXT NOT NULL CHECK(platform IN ('web','ios','android')),
  endpoint_cipher TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE pending_tickets (
  installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  ticket_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  receipt_cipher TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY(installation_id,ticket_id,revision)
);
CREATE UNIQUE INDEX one_pending_revision ON pending_tickets(installation_id,ticket_id);
CREATE TABLE draw_routes (
  draw_key TEXT NOT NULL,
  installation_id TEXT NOT NULL,
  ticket_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY(draw_key,installation_id,ticket_id,revision),
  FOREIGN KEY(installation_id,ticket_id,revision) REFERENCES pending_tickets(installation_id,ticket_id,revision) ON DELETE CASCADE
);
CREATE INDEX routes_by_ticket ON draw_routes(installation_id,ticket_id,revision);
-- Minimal tombstone + outbox: no selections, amounts or result state.
CREATE TABLE notices (
  installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  ticket_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  ready_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK(expires_at > ready_at),
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sent','cancelled')),
  PRIMARY KEY(installation_id,ticket_id,revision)
);
CREATE INDEX notices_due ON notices(status,ready_at,installation_id);
CREATE INDEX pending_expiry ON pending_tickets(expires_at);
CREATE INDEX notices_expiry ON notices(expires_at);
CREATE INDEX installations_expiry ON installations(expires_at);
-- Application inserts a notice only after a definitive trusted engine result.
-- Guard against deleted, expired, superseded or already-processed tickets.
CREATE TRIGGER notice_requires_pending BEFORE INSERT ON notices
WHEN NOT EXISTS (
 SELECT 1 FROM pending_tickets p JOIN installations i ON i.id=p.installation_id
 WHERE p.installation_id=NEW.installation_id AND p.ticket_id=NEW.ticket_id AND p.revision=NEW.revision
 AND p.expires_at>NEW.ready_at AND i.expires_at>NEW.ready_at
)
BEGIN SELECT RAISE(IGNORE); END;
-- Transactional handoff: insertion consumes encrypted pending data and routes.
CREATE TRIGGER notice_consumes_pending AFTER INSERT ON notices
BEGIN
 DELETE FROM pending_tickets WHERE installation_id=NEW.installation_id AND ticket_id=NEW.ticket_id AND revision=NEW.revision;
END;
-- A replay cannot restore a revision for which a tombstone still exists.
CREATE TRIGGER pending_replay_guard BEFORE INSERT ON pending_tickets
WHEN EXISTS (SELECT 1 FROM notices n WHERE n.installation_id=NEW.installation_id AND n.ticket_id=NEW.ticket_id AND n.revision>=NEW.revision)
BEGIN SELECT RAISE(ABORT,'processed revision'); END;
