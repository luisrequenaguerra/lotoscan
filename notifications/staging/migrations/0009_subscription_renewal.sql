-- Staging renewal: only an expiry-only change matching the parent installation
-- is allowed. Ciphertext, revision and routing remain immutable.
DROP TRIGGER pending_immutable;
CREATE TRIGGER pending_immutable BEFORE UPDATE ON pending_tickets
WHEN NEW.installation_id<>OLD.installation_id OR NEW.ticket_id<>OLD.ticket_id OR NEW.revision<>OLD.revision OR NEW.receipt_cipher<>OLD.receipt_cipher
 OR NOT EXISTS(SELECT 1 FROM installations i WHERE i.id=NEW.installation_id AND i.expires_at=NEW.expires_at)
BEGIN SELECT RAISE(ABORT,'replace via new revision'); END;
CREATE TRIGGER installation_renew_pending AFTER UPDATE OF expires_at ON installations
WHEN NEW.expires_at<>OLD.expires_at
BEGIN
 UPDATE pending_tickets SET expires_at=CASE WHEN expires_at=OLD.expires_at THEN NEW.expires_at ELSE min(expires_at,NEW.expires_at) END
 WHERE installation_id=NEW.id AND (expires_at=OLD.expires_at OR expires_at>NEW.expires_at);
END;
