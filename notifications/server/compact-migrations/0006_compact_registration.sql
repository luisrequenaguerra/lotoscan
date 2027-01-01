-- Isolated incremental registration rehearsal. No remote application.
-- Fresh ticket IDs only; edits and incompatible receipts use legacy fallback.
CREATE TABLE compact_registration_command(
 token TEXT PRIMARY KEY NOT NULL CHECK(length(token)=32),
 installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
 route TEXT NOT NULL,
 old_token TEXT,
 revision INTEGER NOT NULL CHECK(revision>0),
 envelope TEXT NOT NULL,
 members TEXT NOT NULL CHECK(json_valid(members) AND json_type(members)='array' AND json_array_length(members) BETWEEN 1 AND 10),
 ticket_id TEXT NOT NULL,
 ticket_revision INTEGER NOT NULL CHECK(ticket_revision>0),
 receipt_expiry INTEGER NOT NULL
) WITHOUT ROWID;
DROP TRIGGER compact_authority_take;
CREATE TRIGGER compact_authority_take AFTER INSERT ON compact_pending_authority
WHEN NOT EXISTS(SELECT 1 FROM compact_registration_command x WHERE x.token=NEW.token AND x.installation_id=NEW.installation_id AND x.route=NEW.route AND x.revision=NEW.revision AND x.envelope=NEW.envelope AND x.members=NEW.members)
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

DROP TRIGGER compact_authority_restore_guard;
CREATE TRIGGER compact_authority_restore_guard BEFORE UPDATE ON compact_pending_authority
WHEN NOT EXISTS(SELECT 1 FROM compact_registration_command x WHERE x.token=NEW.token AND x.old_token=OLD.token AND x.installation_id=OLD.installation_id AND x.route=OLD.route AND x.revision=NEW.revision AND x.envelope=NEW.envelope AND x.members=NEW.members AND NEW.slot=OLD.slot AND NEW.installation_id=OLD.installation_id AND NEW.route=OLD.route AND NEW.state='compact' AND OLD.state='compact' AND NEW.restore_payload IS NULL)
 AND (OLD.state<>'compact' OR NEW.state<>'restoring' OR NEW.slot<>OLD.slot OR NEW.token<>OLD.token OR NEW.installation_id<>OLD.installation_id OR NEW.route<>OLD.route OR NEW.revision<>OLD.revision OR NEW.envelope<>OLD.envelope OR NEW.members<>OLD.members)
BEGIN SELECT RAISE(ABORT,'compact restore transition'); END;

CREATE TRIGGER compact_register_fresh AFTER INSERT ON compact_registration_command
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM ticket_heads WHERE installation_id=NEW.installation_id AND ticket_id=NEW.ticket_id)
 OR (SELECT count(*) FROM ticket_heads WHERE installation_id=NEW.installation_id)>=100
 OR NOT EXISTS(SELECT 1 FROM json_each(NEW.members) m WHERE json_extract(m.value,'$.ticketId')=NEW.ticket_id AND json_extract(m.value,'$.revision')=NEW.ticket_revision AND json_extract(m.value,'$.expiresAt')=NEW.receipt_expiry)
 OR (NEW.old_token IS NULL AND (json_array_length(NEW.members)<>1 OR NEW.revision<>1 OR EXISTS(SELECT 1 FROM compact_pending_authority c WHERE c.installation_id=NEW.installation_id AND c.route=NEW.route)))
 OR (NEW.old_token IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM compact_pending_authority c WHERE c.installation_id=NEW.installation_id AND c.route=NEW.route AND c.token=NEW.old_token AND c.state='compact'
 AND NEW.revision=c.revision+1 AND json_array_length(NEW.members)=json_array_length(c.members)+1
 AND NOT EXISTS(SELECT 1 FROM json_each(c.members) m WHERE NOT EXISTS(SELECT 1 FROM json_each(NEW.members) p WHERE p.value=m.value))
 ))
 THEN RAISE(ABORT,'compact registration mismatch') END;
 INSERT INTO ticket_heads(installation_id,ticket_id,revision,state) VALUES(NEW.installation_id,NEW.ticket_id,NEW.ticket_revision,'pending');
 INSERT INTO compact_pending_authority(installation_id,token,route,revision,envelope,members,state)
 SELECT NEW.installation_id,NEW.token,NEW.route,NEW.revision,NEW.envelope,NEW.members,'compact'
 WHERE NEW.old_token IS NULL;
 UPDATE compact_pending_authority SET token=NEW.token,revision=NEW.revision,envelope=NEW.envelope,members=NEW.members
 WHERE installation_id=NEW.installation_id AND route=NEW.route AND token=NEW.old_token;
 DELETE FROM compact_registration_command WHERE token=NEW.token;
END;
