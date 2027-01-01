-- Preserve early notification entitlements without changing delivery,
-- consent, invitation limits, billing or the existing installation schema.
-- Only installations in production receive grants. No new personal data.
CREATE TABLE notification_founder_policy (
 id INTEGER PRIMARY KEY CHECK(id=1),
 enrollment_open INTEGER NOT NULL CHECK(enrollment_open IN(0,1))
);
INSERT INTO notification_founder_policy VALUES(1,1);
CREATE TABLE notification_founders (
 installation_id TEXT PRIMARY KEY NOT NULL REFERENCES installations(id) ON DELETE CASCADE
) WITHOUT ROWID;

INSERT INTO notification_founders(installation_id)
 SELECT id FROM installations
 WHERE EXISTS(SELECT 1 FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1');

CREATE TRIGGER notification_founder_grant AFTER INSERT ON installations
WHEN EXISTS(SELECT 1 FROM notification_founder_policy WHERE id=1 AND enrollment_open=1)
BEGIN
 INSERT INTO notification_founders(installation_id) VALUES(NEW.id);
END;

-- Closing the founder window affects future admissions only.
CREATE TRIGGER notification_founder_no_reopen BEFORE UPDATE ON notification_founder_policy
WHEN OLD.enrollment_open=0 AND NEW.enrollment_open=1
BEGIN SELECT RAISE(ABORT,'founder window closed'); END;
