ALTER TABLE notification_deliveries ADD COLUMN dispatch_token TEXT;
ALTER TABLE notification_deliveries ADD COLUMN dispatch_until INTEGER;
ALTER TABLE notification_deliveries ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notification_deliveries ADD COLUMN available_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX delivery_dispatch_due ON notification_deliveries(state,available_at,created_at);
CREATE TRIGGER dispatch_terminal AFTER UPDATE OF state ON notification_deliveries
WHEN NEW.state IN ('sent','stopped','cancelled') AND OLD.state<>NEW.state
BEGIN
 UPDATE notices SET status=CASE WHEN NEW.state='sent' THEN 'sent' ELSE 'cancelled' END WHERE delivery_id=NEW.id AND status='queued';
END;
