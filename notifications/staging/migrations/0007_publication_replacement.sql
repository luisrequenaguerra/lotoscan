-- Preserve superseded batches for audit without advancing the checkpoint.
ALTER TABLE publication_batches ADD COLUMN superseded_by TEXT;
DROP INDEX one_active_publication;
CREATE UNIQUE INDEX one_active_publication ON publication_batches(state) WHERE state='active' AND superseded_by IS NULL;
CREATE TABLE publication_replacements (
 old_release TEXT PRIMARY KEY NOT NULL REFERENCES publication_batches(release),
 new_release TEXT UNIQUE NOT NULL CHECK(length(new_release)=40 AND new_release<>old_release),
 base_release TEXT NOT NULL CHECK(length(base_release)=40 AND base_release<>new_release),
 created_at INTEGER NOT NULL,
 events_json TEXT NOT NULL CHECK(json_valid(events_json) AND json_type(events_json)='array' AND json_array_length(events_json)<=128),
 blocked_json TEXT NOT NULL CHECK(json_valid(blocked_json) AND json_type(blocked_json)='array' AND json_array_length(blocked_json)<=128)
);
CREATE TRIGGER publication_replace_guard BEFORE INSERT ON publication_replacements
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM publication_batches WHERE release=NEW.old_release AND base_release=NEW.base_release AND state='active' AND superseded_by IS NULL)
 OR EXISTS(SELECT 1 FROM publication_batches WHERE release=NEW.new_release)
 OR NOT EXISTS(SELECT 1 FROM publication_checkpoint WHERE id=1 AND release=NEW.base_release)
 OR EXISTS(SELECT 1 FROM publication_jobs WHERE release=NEW.old_release AND state='leased' AND lease_until>NEW.created_at)
 THEN RAISE(ABORT,'publication replacement not ready') END;
 -- Every unfinished or blocked draw must occur in the replacement plan
 -- with the same draw identity. Otherwise require explicit review.
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM (
   SELECT draw_key AS k,json_extract(draft_json,'$.drawId') AS ident FROM publication_jobs WHERE release=NEW.old_release AND state<>'done'
   UNION ALL SELECT json_extract(value,'$.key'),json_extract(value,'$.drawId') FROM json_each((SELECT blocked_json FROM publication_batches WHERE release=NEW.old_release))
  ) AS old
  WHERE NOT EXISTS(SELECT 1 FROM json_each(NEW.events_json) WHERE json_extract(value,'$.key')=old.k AND json_extract(value,'$.draft.drawId')=old.ident)
  AND NOT EXISTS(SELECT 1 FROM json_each(NEW.blocked_json) WHERE json_extract(value,'$.key')=old.k AND json_extract(value,'$.drawId')=old.ident)
 ) THEN RAISE(ABORT,'publication replacement loses work') END;
END;
CREATE TRIGGER publication_replace_apply AFTER INSERT ON publication_replacements
BEGIN
 UPDATE publication_batches SET superseded_by=NEW.new_release WHERE release=NEW.old_release;
 UPDATE publication_jobs SET state='queued',lease_token=NULL,lease_until=NULL,cursor_json=NULL WHERE release=NEW.old_release AND state<>'done';
 INSERT INTO publication_batches(release,base_release,created_at,events_json,blocked_json)
 VALUES(NEW.new_release,NEW.base_release,NEW.created_at,NEW.events_json,NEW.blocked_json);
END;
CREATE TRIGGER publication_no_finish_superseded BEFORE UPDATE OF state ON publication_batches
WHEN OLD.superseded_by IS NOT NULL AND NEW.state='done'
BEGIN SELECT RAISE(ABORT,'superseded publication'); END;
