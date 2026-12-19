-- Additive upgrade: the same atomic attestation insert may supersede an
-- attested active batch, but never a live lease or unaccounted draw.
DROP TRIGGER publication_attestation_guard;
DROP TRIGGER publication_attestation_batch;
CREATE TRIGGER publication_attestation_guard BEFORE INSERT ON publication_attestations
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM publication_checkpoint WHERE id=1 AND release=NEW.base_release)
 OR EXISTS(SELECT 1 FROM publication_batches WHERE release=NEW.release)
 THEN RAISE(ABORT,'attestation batch unavailable') END;
 SELECT CASE WHEN json_type(NEW.proof_json,'$.supersedes') IS NULL
 AND EXISTS(SELECT 1 FROM publication_batches WHERE state='active' AND superseded_by IS NULL)
 THEN RAISE(ABORT,'attestation batch unavailable') END;
 SELECT CASE WHEN json_type(NEW.proof_json,'$.supersedes') IS NOT NULL AND (
 json_type(NEW.proof_json,'$.supersedes')<>'text'
 OR NOT EXISTS(SELECT 1 FROM publication_batches b JOIN publication_attestations a ON a.release=b.release
 WHERE b.release=json_extract(NEW.proof_json,'$.supersedes') AND b.base_release=NEW.base_release AND b.state='active' AND b.superseded_by IS NULL
 AND a.base_release=b.base_release AND a.events_json=b.events_json AND a.blocked_json=b.blocked_json)
 ) THEN RAISE(ABORT,'attested replacement unavailable') END;
 -- Conservative coverage includes already completed jobs: a reversal to
 -- baseline or removal requires review, not silent loss of prior work.
 SELECT CASE WHEN EXISTS(
 SELECT 1 FROM (
 SELECT draw_key AS k,json_extract(draft_json,'$.drawId') AS ident FROM publication_jobs WHERE release=json_extract(NEW.proof_json,'$.supersedes')
 UNION ALL SELECT json_extract(value,'$.key'),json_extract(value,'$.drawId') FROM json_each((SELECT blocked_json FROM publication_batches WHERE release=json_extract(NEW.proof_json,'$.supersedes')))
 ) AS old
 WHERE NOT EXISTS(SELECT 1 FROM json_each(NEW.events_json) WHERE json_extract(value,'$.key')=old.k AND json_extract(value,'$.draft.drawId')=old.ident)
 AND NOT EXISTS(SELECT 1 FROM json_each(NEW.blocked_json) WHERE json_extract(value,'$.key')=old.k AND json_extract(value,'$.drawId')=old.ident)
 ) THEN RAISE(ABORT,'attested replacement loses work') END;
END;
CREATE TRIGGER publication_attestation_batch AFTER INSERT ON publication_attestations
BEGIN
 INSERT INTO publication_batches(release,base_release,created_at,events_json,blocked_json)
 SELECT NEW.release,NEW.base_release,NEW.created_at,NEW.events_json,NEW.blocked_json
 WHERE json_type(NEW.proof_json,'$.supersedes') IS NULL;
 INSERT INTO publication_replacements(old_release,new_release,base_release,created_at,events_json,blocked_json)
 SELECT json_extract(NEW.proof_json,'$.supersedes'),NEW.release,NEW.base_release,NEW.created_at,NEW.events_json,NEW.blocked_json
 WHERE json_type(NEW.proof_json,'$.supersedes')='text';
END;
