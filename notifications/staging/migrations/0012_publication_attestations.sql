-- Additive, isolated staging migration. An authenticated attestation and its
-- batch are created in the same SQL statement; neither can exist halfway.
CREATE TABLE publication_attestations (
 release TEXT PRIMARY KEY NOT NULL CHECK(length(release)=40),
 base_release TEXT NOT NULL CHECK(length(base_release)=40 AND base_release<>release),
 created_at INTEGER NOT NULL,
 events_json TEXT NOT NULL CHECK(json_valid(events_json) AND json_type(events_json)='array' AND json_array_length(events_json)<=128),
 blocked_json TEXT NOT NULL CHECK(json_valid(blocked_json) AND json_type(blocked_json)='array' AND json_array_length(blocked_json)<=128),
 proof_json TEXT NOT NULL CHECK(json_valid(proof_json) AND json_type(proof_json)='object' AND length(proof_json)<=4096 AND json_extract(proof_json,'$.base') IS base_release AND json_extract(proof_json,'$.release') IS release)
);
CREATE TRIGGER publication_attestation_guard BEFORE INSERT ON publication_attestations
WHEN NOT EXISTS(SELECT 1 FROM publication_checkpoint WHERE id=1 AND release=NEW.base_release)
 OR EXISTS(SELECT 1 FROM publication_batches WHERE state='active' AND superseded_by IS NULL)
 OR EXISTS(SELECT 1 FROM publication_batches WHERE release=NEW.release)
BEGIN SELECT RAISE(ABORT,'attestation batch unavailable'); END;
CREATE TRIGGER publication_attestation_batch AFTER INSERT ON publication_attestations
BEGIN
 INSERT INTO publication_batches(release,base_release,created_at,events_json,blocked_json)
 VALUES(NEW.release,NEW.base_release,NEW.created_at,NEW.events_json,NEW.blocked_json);
END;
CREATE TRIGGER publication_attestation_immutable BEFORE UPDATE ON publication_attestations
BEGIN SELECT RAISE(ABORT,'immutable attestation'); END;
CREATE TRIGGER publication_attestation_no_delete BEFORE DELETE ON publication_attestations
BEGIN SELECT RAISE(ABORT,'immutable attestation'); END;
