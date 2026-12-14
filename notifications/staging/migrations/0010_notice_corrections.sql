-- Staging: retain only routing metadata while an alert is queued.
-- No receipt ciphertext, combination, prize or result state is retained here.
CREATE TABLE notice_draw_routes(
 draw_key TEXT NOT NULL,
 installation_id TEXT NOT NULL,
 ticket_id TEXT NOT NULL,
 revision INTEGER NOT NULL,
 PRIMARY KEY(draw_key,installation_id,ticket_id,revision),
 FOREIGN KEY(installation_id,ticket_id,revision) REFERENCES notices(installation_id,ticket_id,revision) ON DELETE CASCADE
);
CREATE INDEX notice_routes_by_ticket ON notice_draw_routes(installation_id,ticket_id,revision);
DROP TRIGGER notice_consumes_pending;
CREATE TRIGGER notice_consumes_pending AFTER INSERT ON notices
BEGIN
 INSERT INTO notice_draw_routes(draw_key,installation_id,ticket_id,revision)
 SELECT draw_key,installation_id,ticket_id,revision FROM draw_routes
 WHERE installation_id=NEW.installation_id AND ticket_id=NEW.ticket_id AND revision=NEW.revision;
 DELETE FROM pending_tickets WHERE installation_id=NEW.installation_id AND ticket_id=NEW.ticket_id AND revision=NEW.revision;
END;
CREATE TRIGGER notice_routes_cleanup AFTER UPDATE OF status ON notices
WHEN NEW.status<>'queued'
BEGIN
 DELETE FROM notice_draw_routes WHERE installation_id=NEW.installation_id AND ticket_id=NEW.ticket_id AND revision=NEW.revision;
END;
-- New or changed data (including blocked draws) may invalidate a queued
-- alert. Round-based sports routes have no guaranteed date correspondence;
-- conservatively suppress queued alerts of that game when its data changes.
-- Old staging alerts without provenance are suppressed on any changed draw.
-- A replacement publication also runs this trigger. Already accepted pushes
-- cannot be withdrawn. Do not silently restore a closed revision.
CREATE TRIGGER publication_invalidate_queued AFTER INSERT ON publication_batches
WHEN json_array_length(NEW.events_json)+json_array_length(NEW.blocked_json)>0
BEGIN
 UPDATE notices SET status='cancelled' WHERE status='queued' AND (
  NOT EXISTS(SELECT 1 FROM notice_draw_routes r WHERE r.installation_id=notices.installation_id AND r.ticket_id=notices.ticket_id AND r.revision=notices.revision)
  OR (installation_id,ticket_id,revision) IN (
   SELECT r.installation_id,r.ticket_id,r.revision FROM notice_draw_routes r
   JOIN (SELECT json_extract(value,'$.key') AS k FROM json_each(NEW.events_json)
         UNION SELECT json_extract(value,'$.key') FROM json_each(NEW.blocked_json)) AS changed
   ON r.draw_key=substr(changed.k,1,4)||':date:'||substr(changed.k,6)
      OR (substr(changed.k,1,4) IN ('LAQU','QGOL') AND r.draw_key LIKE substr(changed.k,1,4)||':round:%')
  )
 );
END;
