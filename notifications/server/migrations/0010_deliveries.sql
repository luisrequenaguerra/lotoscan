-- Production-only durable grouping; does not enable a dispatcher.
CREATE TABLE notification_deliveries (
 id TEXT PRIMARY KEY NOT NULL,
 installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
 created_at INTEGER NOT NULL,
 cutoff INTEGER NOT NULL CHECK(cutoff<=created_at),
 member_count INTEGER NOT NULL DEFAULT 0 CHECK(member_count BETWEEN 0 AND 100),
 state TEXT NOT NULL DEFAULT 'prepared' CHECK(state IN ('prepared','dispatching','sent','stopped','cancelled'))
);
CREATE UNIQUE INDEX one_active_delivery ON notification_deliveries(installation_id) WHERE state IN ('prepared','dispatching');
ALTER TABLE notices ADD COLUMN delivery_id TEXT REFERENCES notification_deliveries(id) ON DELETE SET NULL;
CREATE INDEX unclaimed_notices_by_installation ON notices(installation_id,ready_at,ticket_id,revision) WHERE status='queued' AND delivery_id IS NULL;
CREATE INDEX delivery_members ON notices(delivery_id);
CREATE TRIGGER delivery_claim_members AFTER INSERT ON notification_deliveries
BEGIN
 UPDATE notices SET delivery_id=NEW.id WHERE rowid IN (
  SELECT n.rowid FROM notices n
  JOIN installations i ON i.id=n.installation_id
  JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision
  WHERE n.installation_id=NEW.installation_id AND n.status='queued' AND n.delivery_id IS NULL
  AND n.ready_at<=NEW.cutoff AND n.expires_at>NEW.created_at AND i.expires_at>NEW.created_at AND h.state='closed'
  ORDER BY n.ready_at,n.ticket_id,n.revision LIMIT 100
 );
 UPDATE notification_deliveries SET member_count=(SELECT count(*) FROM notices WHERE delivery_id=NEW.id) WHERE id=NEW.id;
END;
