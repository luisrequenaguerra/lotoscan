-- Preserve encrypted receipts only during the unsent notice window.
-- No plaintext or prize data. Never restore an uncertain/in-flight send.
CREATE TABLE notice_recheck_receipts(
 installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
 ticket_id TEXT NOT NULL,
 revision INTEGER NOT NULL,
 receipt_cipher TEXT NOT NULL,
 receipt_expires_at INTEGER NOT NULL,
 notice_expires_at INTEGER NOT NULL,
 routes_json TEXT NOT NULL CHECK(json_valid(routes_json) AND json_type(routes_json)='array'),
 restoring INTEGER NOT NULL DEFAULT 0 CHECK(restoring IN (0,1)),
 PRIMARY KEY(installation_id,ticket_id,revision)
);
CREATE INDEX recheck_expiry ON notice_recheck_receipts(notice_expires_at);
DROP TRIGGER notice_consumes_pending;
CREATE TRIGGER notice_consumes_pending AFTER INSERT ON notices
BEGIN
 INSERT INTO notice_draw_routes(draw_key,installation_id,ticket_id,revision)
 SELECT draw_key,installation_id,ticket_id,revision FROM draw_routes
 WHERE installation_id=NEW.installation_id AND ticket_id=NEW.ticket_id AND revision=NEW.revision;
 INSERT INTO notice_recheck_receipts(installation_id,ticket_id,revision,receipt_cipher,receipt_expires_at,notice_expires_at,routes_json)
 SELECT p.installation_id,p.ticket_id,p.revision,p.receipt_cipher,p.expires_at,NEW.expires_at,
 (SELECT json_group_array(r.draw_key) FROM draw_routes r WHERE r.installation_id=p.installation_id AND r.ticket_id=p.ticket_id AND r.revision=p.revision)
 FROM pending_tickets p WHERE p.installation_id=NEW.installation_id AND p.ticket_id=NEW.ticket_id AND p.revision=NEW.revision;
 DELETE FROM pending_tickets WHERE installation_id=NEW.installation_id AND ticket_id=NEW.ticket_id AND revision=NEW.revision;
END;
CREATE TRIGGER notice_recheck_terminal AFTER UPDATE OF status ON notices
WHEN NEW.status<>'queued'
BEGIN
 DELETE FROM notice_recheck_receipts WHERE installation_id=NEW.installation_id AND ticket_id=NEW.ticket_id AND revision=NEW.revision AND restoring=0;
END;
CREATE TRIGGER notice_recheck_deleted AFTER DELETE ON notices
BEGIN
 DELETE FROM notice_recheck_receipts WHERE installation_id=OLD.installation_id AND ticket_id=OLD.ticket_id AND revision=OLD.revision AND restoring=0;
END;
DROP TRIGGER head_monotonic;
CREATE TRIGGER head_monotonic BEFORE UPDATE ON ticket_heads
WHEN NEW.installation_id<>OLD.installation_id OR NEW.ticket_id<>OLD.ticket_id
 OR NEW.revision<OLD.revision
 OR (NEW.revision=OLD.revision AND NOT (
 (OLD.state='pending' AND NEW.state='closed')
 OR (OLD.state='closed' AND NEW.state='pending'
 AND EXISTS(SELECT 1 FROM notice_recheck_receipts x WHERE x.installation_id=OLD.installation_id AND x.ticket_id=OLD.ticket_id AND x.revision=OLD.revision AND x.restoring=1)
 AND NOT EXISTS(SELECT 1 FROM notices n WHERE n.installation_id=OLD.installation_id AND n.ticket_id=OLD.ticket_id AND n.revision=OLD.revision))))
 OR (NEW.revision>OLD.revision AND NEW.state NOT IN ('pending','deleted'))
BEGIN SELECT RAISE(ABORT,'invalid ticket transition'); END;
DROP TRIGGER publication_invalidate_queued;
CREATE TRIGGER publication_invalidate_queued AFTER INSERT ON publication_batches
WHEN json_array_length(NEW.events_json)+json_array_length(NEW.blocked_json)>0
BEGIN
 -- Restore only affected queued alerts with complete encrypted provenance
 -- and no dispatching delivery. Prepared (never in flight) groups may be rebuilt.
 UPDATE notice_recheck_receipts SET restoring=1 WHERE restoring=0
 AND notice_expires_at>NEW.created_at AND receipt_expires_at>NEW.created_at
 AND json_array_length(routes_json)>0
 AND EXISTS(SELECT 1 FROM installations i WHERE i.id=notice_recheck_receipts.installation_id AND i.expires_at>NEW.created_at)
 AND EXISTS(SELECT 1 FROM ticket_heads h WHERE h.installation_id=notice_recheck_receipts.installation_id AND h.ticket_id=notice_recheck_receipts.ticket_id AND h.revision=notice_recheck_receipts.revision AND h.state='closed')
 AND EXISTS(SELECT 1 FROM notices n LEFT JOIN notification_deliveries d ON d.id=n.delivery_id WHERE n.installation_id=notice_recheck_receipts.installation_id AND n.ticket_id=notice_recheck_receipts.ticket_id AND n.revision=notice_recheck_receipts.revision AND n.status='queued' AND (n.delivery_id IS NULL OR (d.state='prepared' AND d.attempts=0)))
 AND (installation_id,ticket_id,revision) IN (
 SELECT r.installation_id,r.ticket_id,r.revision FROM notice_draw_routes r
 JOIN (SELECT json_extract(value,'$.key') AS k,json_extract(value,'$.draft.season') AS season,json_extract(value,'$.draft.round') AS round FROM json_each(NEW.events_json)
 UNION SELECT json_extract(value,'$.key'),NULL,NULL FROM json_each(NEW.blocked_json)) AS changed
 ON r.draw_key=substr(changed.k,1,4)||':date:'||substr(changed.k,6)
 OR (changed.season IS NOT NULL AND changed.round IS NOT NULL AND r.draw_key=substr(changed.k,1,4)||':round:'||changed.season||':'||changed.round)
 );
 DELETE FROM notices WHERE (installation_id,ticket_id,revision) IN (SELECT installation_id,ticket_id,revision FROM notice_recheck_receipts WHERE restoring=1);
 UPDATE ticket_heads SET state='pending' WHERE state='closed' AND (installation_id,ticket_id,revision) IN (SELECT installation_id,ticket_id,revision FROM notice_recheck_receipts WHERE restoring=1);
 INSERT INTO pending_tickets(installation_id,ticket_id,revision,receipt_cipher,expires_at)
 SELECT x.installation_id,x.ticket_id,x.revision,x.receipt_cipher,min(x.receipt_expires_at,i.expires_at)
 FROM notice_recheck_receipts x JOIN installations i ON i.id=x.installation_id WHERE x.restoring=1;
 INSERT INTO draw_routes(draw_key,installation_id,ticket_id,revision)
 SELECT r.value,x.installation_id,x.ticket_id,x.revision FROM notice_recheck_receipts x,json_each(x.routes_json) r WHERE x.restoring=1;
 DELETE FROM notice_recheck_receipts WHERE restoring=1;
 -- Remaining affected notices lack reliable identity or may have been sent.
 UPDATE notices SET status='cancelled' WHERE status='queued' AND (
 NOT EXISTS(SELECT 1 FROM notice_draw_routes r WHERE r.installation_id=notices.installation_id AND r.ticket_id=notices.ticket_id AND r.revision=notices.revision)
 OR (installation_id,ticket_id,revision) IN (
 SELECT r.installation_id,r.ticket_id,r.revision FROM notice_draw_routes r
 JOIN (SELECT json_extract(value,'$.key') AS k FROM json_each(NEW.events_json)
 UNION SELECT json_extract(value,'$.key') FROM json_each(NEW.blocked_json)) AS changed
 ON r.draw_key=substr(changed.k,1,4)||':date:'||substr(changed.k,6)
 OR (substr(changed.k,1,4) IN ('LAQU','QGOL') AND r.draw_key LIKE substr(changed.k,1,4)||':round:%')
 ));
END;
