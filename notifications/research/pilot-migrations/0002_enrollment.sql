-- New production database only. Do not apply to the Personal pilot D1.
-- This migration deliberately leaves the production guard empty.
CREATE TABLE notification_production_guard (
 id INTEGER PRIMARY KEY CHECK(id=1),
 environment TEXT NOT NULL CHECK(environment='lotoscan-notifications-production-v1')
);
CREATE TABLE enrollment_admissions (
 invite_hash TEXT PRIMARY KEY NOT NULL CHECK(length(invite_hash)=64),
 expires_at INTEGER NOT NULL,
 consumed_id TEXT UNIQUE,
 CHECK(consumed_id IS NULL OR length(consumed_id)=32)
);
CREATE INDEX enrollment_admissions_expiry ON enrollment_admissions(expires_at);
CREATE TABLE installations (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=32),
 credential_hash TEXT NOT NULL CHECK(length(credential_hash)=64),
 platform TEXT NOT NULL CHECK(platform IN ('web','ios','android')),
 endpoint_cipher TEXT NOT NULL,
 endpoint_fingerprint TEXT NOT NULL UNIQUE CHECK(length(endpoint_fingerprint)=64),
 admission_hash TEXT NOT NULL UNIQUE REFERENCES enrollment_admissions(invite_hash),
 expires_at INTEGER NOT NULL
);
CREATE INDEX installations_expiry ON installations(expires_at);
-- Consumption is in the same SQL transaction as installation creation.
-- No partial successful enrollment and no reuse after revocation.
CREATE TRIGGER enrollment_requires_admission BEFORE INSERT ON installations
WHEN NOT EXISTS(SELECT 1 FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1')
 OR NOT EXISTS(SELECT 1 FROM enrollment_admissions WHERE invite_hash=NEW.admission_hash AND consumed_id IS NULL)
 OR EXISTS(SELECT 1 FROM enrollment_admissions WHERE consumed_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'invalid admission'); END;
CREATE TRIGGER enrollment_consumes_admission AFTER INSERT ON installations
BEGIN UPDATE enrollment_admissions SET consumed_id=NEW.id WHERE invite_hash=NEW.admission_hash AND consumed_id IS NULL; END;
CREATE TRIGGER enrollment_admission_immutable BEFORE UPDATE ON enrollment_admissions
WHEN NEW.invite_hash<>OLD.invite_hash OR NEW.expires_at<>OLD.expires_at OR OLD.consumed_id IS NOT NULL OR NEW.consumed_id IS NULL
BEGIN SELECT RAISE(ABORT,'invalid admission transition'); END;
