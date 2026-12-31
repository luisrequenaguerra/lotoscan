-- Local cutover rehearsal ONLY. Do not apply remotely until edit/status,
-- expiry and full publication runtime integration are ready.
-- Multiple independent single-date groups; one shadow transfer at a time.
-- No second notification outbox.
CREATE TABLE compact_pending_authority(
 slot INTEGER PRIMARY KEY,
 installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
 token TEXT NOT NULL UNIQUE CHECK(length(token)=32),
 route TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 envelope TEXT NOT NULL,
 members TEXT NOT NULL CHECK(json_valid(members) AND json_type(members)='array' AND json_array_length(members) BETWEEN 1 AND 10),
 state TEXT NOT NULL CHECK(state IN('compact','restoring')),
 restore_payload TEXT,
 UNIQUE(installation_id,route),
 CHECK((state='compact' AND restore_payload IS NULL) OR (state='restoring' AND json_valid(restore_payload) AND json_type(restore_payload)='array'))
);
CREATE INDEX compact_pending_route ON compact_pending_authority(route,installation_id,slot);

-- Do not close the existing head when its pending representation moves.
DROP TRIGGER pending_closes_head;
CREATE TRIGGER pending_closes_head AFTER DELETE ON pending_tickets
WHEN NOT EXISTS(SELECT 1 FROM compact_pending_authority c,json_each(c.members) m
 WHERE c.installation_id=OLD.installation_id AND json_extract(m.value,'$.ticketId')=OLD.ticket_id AND json_extract(m.value,'$.revision')=OLD.revision)
BEGIN
 UPDATE ticket_heads SET state='closed' WHERE installation_id=OLD.installation_id AND ticket_id=OLD.ticket_id AND revision=OLD.revision AND state='pending';
END;

CREATE TRIGGER compact_authority_take AFTER INSERT ON compact_pending_authority
BEGIN
 -- Transfer is all-or-nothing. The shadow's nonce is invalidated on any
 -- relevant source mutation. Verify every identity, revision and expiry again.
 SELECT CASE WHEN NEW.state<>'compact' OR NOT EXISTS(
 SELECT 1 FROM compact_cutover_shadow s,json_each(s.payload) g WHERE s.slot=1 AND s.state='ready' AND s.token=NEW.token AND s.installation_id=NEW.installation_id
 AND json_extract(g.value,'$.route')=NEW.route
 AND json_extract(g.value,'$.revision')=NEW.revision AND json_extract(g.value,'$.envelope')=NEW.envelope
 AND json_extract(g.value,'$.members')=NEW.members)
 OR EXISTS(SELECT 1 FROM notices WHERE installation_id=NEW.installation_id AND status='queued')
 OR EXISTS(SELECT 1 FROM notification_deliveries WHERE installation_id=NEW.installation_id AND state IN('prepared','dispatching'))
 OR EXISTS(SELECT 1 FROM json_each(NEW.members) m WHERE NOT EXISTS(
 SELECT 1 FROM pending_tickets p JOIN ticket_heads h ON h.installation_id=p.installation_id AND h.ticket_id=p.ticket_id AND h.revision=p.revision
 WHERE p.installation_id=NEW.installation_id AND p.ticket_id=json_extract(m.value,'$.ticketId') AND p.revision=json_extract(m.value,'$.revision')
 AND p.expires_at=json_extract(m.value,'$.expiresAt') AND h.state='pending'
 AND (SELECT count(*) FROM draw_routes r WHERE r.installation_id=p.installation_id AND r.ticket_id=p.ticket_id AND r.revision=p.revision)=1
 AND EXISTS(SELECT 1 FROM draw_routes r WHERE r.installation_id=p.installation_id AND r.ticket_id=p.ticket_id AND r.revision=p.revision AND r.draw_key=NEW.route)))
 THEN RAISE(ABORT,'compact transfer mismatch') END;
 DELETE FROM pending_tickets WHERE installation_id=NEW.installation_id
 AND (ticket_id,revision) IN (SELECT json_extract(value,'$.ticketId'),json_extract(value,'$.revision') FROM json_each(NEW.members));
 SELECT CASE WHEN changes()<>json_array_length(NEW.members) THEN RAISE(ABORT,'compact transfer count') END;
 DELETE FROM compact_cutover_shadow WHERE installation_id=NEW.installation_id;
END;

-- The old registration path must not acknowledge edits to a compact member
-- before it has been restored. These guards are rehearsal-only, not a UX.
CREATE TRIGGER compact_head_edit_guard BEFORE UPDATE ON ticket_heads
WHEN EXISTS(SELECT 1 FROM compact_pending_authority c,json_each(c.members) m
 WHERE c.installation_id=OLD.installation_id AND json_extract(m.value,'$.ticketId')=OLD.ticket_id)
BEGIN SELECT RAISE(ABORT,'restore compact receipt first'); END;
CREATE TRIGGER compact_pending_insert_guard BEFORE INSERT ON pending_tickets
WHEN EXISTS(SELECT 1 FROM compact_pending_authority c,json_each(c.members) m
 WHERE c.installation_id=NEW.installation_id AND c.state='compact' AND json_extract(m.value,'$.ticketId')=NEW.ticket_id)
BEGIN SELECT RAISE(ABORT,'compact receipt already authoritative'); END;

CREATE TRIGGER compact_authority_restore_guard BEFORE UPDATE ON compact_pending_authority
WHEN OLD.state<>'compact' OR NEW.state<>'restoring' OR NEW.slot<>OLD.slot OR NEW.token<>OLD.token OR NEW.installation_id<>OLD.installation_id OR NEW.route<>OLD.route OR NEW.revision<>OLD.revision OR NEW.envelope<>OLD.envelope OR NEW.members<>OLD.members
BEGIN SELECT RAISE(ABORT,'compact restore transition'); END;

CREATE TRIGGER compact_authority_restore AFTER UPDATE OF state ON compact_pending_authority
WHEN NEW.state='restoring'
BEGIN
 SELECT CASE WHEN json_array_length(NEW.restore_payload)<>json_array_length(NEW.members)
 OR EXISTS(SELECT 1 FROM json_each(NEW.members) m WHERE NOT EXISTS(
 SELECT 1 FROM json_each(NEW.restore_payload) p
 WHERE json_extract(p.value,'$.ticketId')=json_extract(m.value,'$.ticketId')
 AND json_extract(p.value,'$.revision')=json_extract(m.value,'$.revision')
 AND json_extract(p.value,'$.expiresAt')=json_extract(m.value,'$.expiresAt')
 AND json_type(p.value,'$.cipher')='text'))
 THEN RAISE(ABORT,'compact restore mismatch') END;
 INSERT INTO pending_tickets(installation_id,ticket_id,revision,receipt_cipher,expires_at)
 SELECT NEW.installation_id,json_extract(value,'$.ticketId'),json_extract(value,'$.revision'),json_extract(value,'$.cipher'),json_extract(value,'$.expiresAt') FROM json_each(NEW.restore_payload);
 SELECT CASE WHEN changes()<>json_array_length(NEW.members) THEN RAISE(ABORT,'compact restore count') END;
 INSERT INTO draw_routes(draw_key,installation_id,ticket_id,revision)
 SELECT NEW.route,NEW.installation_id,json_extract(value,'$.ticketId'),json_extract(value,'$.revision') FROM json_each(NEW.members);
 DELETE FROM compact_pending_authority WHERE slot=NEW.slot;
END;
