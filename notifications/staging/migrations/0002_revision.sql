-- Staging only: apply after storage.sql to an empty database.
CREATE TABLE ticket_heads (
  installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  ticket_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  state TEXT NOT NULL CHECK(state IN ('pending','closed','deleted')),
  PRIMARY KEY(installation_id,ticket_id)
);
CREATE TRIGGER head_monotonic BEFORE UPDATE ON ticket_heads
WHEN NEW.installation_id<>OLD.installation_id OR NEW.ticket_id<>OLD.ticket_id
 OR NEW.revision<OLD.revision
 OR (NEW.revision=OLD.revision AND NOT (OLD.state='pending' AND NEW.state='closed'))
 OR (NEW.revision>OLD.revision AND NEW.state NOT IN ('pending','deleted'))
BEGIN SELECT RAISE(ABORT,'invalid ticket transition'); END;
CREATE TRIGGER head_supersedes AFTER UPDATE ON ticket_heads
WHEN NEW.revision>OLD.revision
BEGIN
 DELETE FROM pending_tickets WHERE installation_id=NEW.installation_id AND ticket_id=NEW.ticket_id AND revision<NEW.revision;
 UPDATE notices SET status='cancelled' WHERE installation_id=NEW.installation_id AND ticket_id=NEW.ticket_id AND revision<NEW.revision AND status='queued';
END;
CREATE TRIGGER pending_needs_head BEFORE INSERT ON pending_tickets
WHEN NOT EXISTS (SELECT 1 FROM ticket_heads h WHERE h.installation_id=NEW.installation_id AND h.ticket_id=NEW.ticket_id AND h.revision=NEW.revision AND h.state='pending')
BEGIN SELECT RAISE(ABORT,'no active ticket revision'); END;
CREATE TRIGGER pending_immutable BEFORE UPDATE ON pending_tickets
BEGIN SELECT RAISE(ABORT,'replace via new revision'); END;
CREATE TRIGGER pending_closes_head AFTER DELETE ON pending_tickets
BEGIN
 UPDATE ticket_heads SET state='closed' WHERE installation_id=OLD.installation_id AND ticket_id=OLD.ticket_id AND revision=OLD.revision AND state='pending';
END;
-- Keep heads for the installation lifetime, even after notice cleanup.
-- Registration/edition: authenticated server uses one atomic transaction/batch:
-- advance or create head, insert pending ciphertext, insert its routes.
-- Deletion: advance head to deleted, no pending ciphertext inserted.
-- All mutations must use server-authorized installation ID and server clock.
