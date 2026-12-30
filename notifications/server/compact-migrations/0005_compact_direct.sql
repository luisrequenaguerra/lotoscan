-- Isolated one-group direct settlement rehearsal. No live migration.
-- Retain existing outbox, individual revision tombstones and encrypted
-- correction provenance. No reconstruction of pending rows or routes.
CREATE TABLE compact_direct_settlement(
 slot INTEGER PRIMARY KEY CHECK(slot=1),
 token TEXT NOT NULL,
 installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
 route TEXT NOT NULL,
 ready_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at>ready_at),
 members TEXT NOT NULL CHECK(json_valid(members) AND json_type(members)='array' AND json_array_length(members) BETWEEN 1 AND 10)
);
DROP TRIGGER notice_requires_pending;
CREATE TRIGGER notice_requires_pending BEFORE INSERT ON notices
WHEN NOT EXISTS (
 SELECT 1 FROM pending_tickets p JOIN installations i ON i.id=p.installation_id
 WHERE p.installation_id=NEW.installation_id AND p.ticket_id=NEW.ticket_id AND p.revision=NEW.revision
 AND p.expires_at>NEW.ready_at AND i.expires_at>NEW.ready_at
) AND NOT EXISTS (
 SELECT 1 FROM compact_direct_settlement s JOIN compact_pending_authority c ON c.slot=s.slot AND c.token=s.token AND c.installation_id=s.installation_id
 JOIN installations i ON i.id=s.installation_id JOIN json_each(s.members) m
 JOIN ticket_heads h ON h.installation_id=s.installation_id AND h.ticket_id=json_extract(m.value,'$.ticketId') AND h.revision=json_extract(m.value,'$.revision')
 WHERE s.installation_id=NEW.installation_id AND s.ready_at=NEW.ready_at AND s.expires_at=NEW.expires_at
 AND h.ticket_id=NEW.ticket_id AND h.revision=NEW.revision AND h.state='pending'
 AND json_extract(m.value,'$.expiresAt')>NEW.ready_at AND i.expires_at>NEW.ready_at
)
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER compact_direct_settle AFTER INSERT ON compact_direct_settlement
BEGIN
 SELECT CASE WHEN NOT EXISTS(
 SELECT 1 FROM compact_pending_authority c JOIN installations i ON i.id=c.installation_id
 WHERE c.slot=NEW.slot AND c.token=NEW.token AND c.installation_id=NEW.installation_id AND c.route=NEW.route AND c.state='compact'
 AND i.expires_at>NEW.ready_at AND json_array_length(c.members)=json_array_length(NEW.members)
 AND NOT EXISTS(SELECT 1 FROM json_each(c.members) m WHERE NOT EXISTS(
 SELECT 1 FROM json_each(NEW.members) p JOIN ticket_heads h ON h.installation_id=c.installation_id AND h.ticket_id=json_extract(p.value,'$.ticketId') AND h.revision=json_extract(p.value,'$.revision')
 WHERE json_extract(p.value,'$.ticketId')=json_extract(m.value,'$.ticketId')
 AND json_extract(p.value,'$.revision')=json_extract(m.value,'$.revision')
 AND json_extract(p.value,'$.expiresAt')=json_extract(m.value,'$.expiresAt')
 AND json_extract(p.value,'$.expiresAt')>NEW.ready_at AND json_type(p.value,'$.cipher')='text' AND h.state='pending'
 AND NOT EXISTS(SELECT 1 FROM pending_tickets t WHERE t.installation_id=h.installation_id AND t.ticket_id=h.ticket_id)
 )))
 THEN RAISE(ABORT,'compact settlement mismatch') END;
 INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at)
 SELECT NEW.installation_id,json_extract(value,'$.ticketId'),json_extract(value,'$.revision'),NEW.ready_at,NEW.expires_at FROM json_each(NEW.members);
 SELECT CASE WHEN changes()<>json_array_length(NEW.members) THEN RAISE(ABORT,'compact notice count') END;
 INSERT INTO notice_draw_routes(draw_key,installation_id,ticket_id,revision)
 SELECT NEW.route,NEW.installation_id,json_extract(value,'$.ticketId'),json_extract(value,'$.revision') FROM json_each(NEW.members);
 INSERT INTO notice_recheck_receipts(installation_id,ticket_id,revision,receipt_cipher,receipt_expires_at,notice_expires_at,routes_json)
 SELECT NEW.installation_id,json_extract(value,'$.ticketId'),json_extract(value,'$.revision'),json_extract(value,'$.cipher'),json_extract(value,'$.expiresAt'),NEW.expires_at,json_array(NEW.route) FROM json_each(NEW.members);
 DELETE FROM compact_pending_authority WHERE slot=NEW.slot AND token=NEW.token;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'compact authority missing') END;
 UPDATE ticket_heads SET state='closed' WHERE installation_id=NEW.installation_id AND state='pending'
 AND (ticket_id,revision) IN (SELECT json_extract(value,'$.ticketId'),json_extract(value,'$.revision') FROM json_each(NEW.members));
 SELECT CASE WHEN changes()<>json_array_length(NEW.members) THEN RAISE(ABORT,'compact head count') END;
 DELETE FROM compact_direct_settlement WHERE slot=NEW.slot;
END;
