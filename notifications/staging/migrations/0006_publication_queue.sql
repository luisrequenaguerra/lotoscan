-- Staging-only durable publication work. No scheduler or push delivery.
CREATE TABLE publication_checkpoint (
 id INTEGER PRIMARY KEY CHECK(id=1),
 release TEXT NOT NULL CHECK(length(release)=40)
);
CREATE TABLE publication_batches (
 release TEXT PRIMARY KEY NOT NULL CHECK(length(release)=40),
 base_release TEXT NOT NULL CHECK(length(base_release)=40 AND base_release<>release),
 created_at INTEGER NOT NULL,
 state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','done')),
 events_json TEXT NOT NULL CHECK(json_valid(events_json) AND json_type(events_json)='array' AND json_array_length(events_json)<=128),
 blocked_json TEXT NOT NULL CHECK(json_valid(blocked_json) AND json_type(blocked_json)='array' AND json_array_length(blocked_json)<=128)
);
CREATE UNIQUE INDEX one_active_publication ON publication_batches(state) WHERE state='active';
CREATE TABLE publication_jobs (
 release TEXT NOT NULL REFERENCES publication_batches(release) ON DELETE CASCADE,
 draw_key TEXT NOT NULL,
 draft_json TEXT NOT NULL CHECK(json_valid(draft_json)),
 state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','leased','done')),
 available_at INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
 lease_token TEXT,
 lease_until INTEGER,
 cursor_json TEXT CHECK(cursor_json IS NULL OR json_valid(cursor_json)),
 last_error TEXT CHECK(last_error IS NULL OR last_error IN ('publication','reconciliation','storage')),
 PRIMARY KEY(release,draw_key),
 CHECK((state='leased' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR (state<>'leased' AND lease_token IS NULL AND lease_until IS NULL))
);
CREATE INDEX publication_jobs_ready ON publication_jobs(release,state,available_at,draw_key);
CREATE INDEX publication_jobs_expired ON publication_jobs(release,state,lease_until,draw_key);
CREATE TRIGGER publication_batch_insert BEFORE INSERT ON publication_batches
WHEN NOT EXISTS(SELECT 1 FROM publication_checkpoint WHERE id=1 AND release=NEW.base_release)
BEGIN SELECT RAISE(ABORT,'publication checkpoint mismatch'); END;
CREATE TRIGGER publication_batch_jobs AFTER INSERT ON publication_batches
BEGIN
 INSERT INTO publication_jobs(release,draw_key,draft_json,available_at)
 SELECT NEW.release,json_extract(value,'$.key'),json_extract(value,'$.draft'),NEW.created_at FROM json_each(NEW.events_json);
END;
CREATE TRIGGER publication_batch_finish BEFORE UPDATE OF state ON publication_batches
WHEN NEW.state='done' AND (OLD.state<>'active' OR NOT EXISTS(SELECT 1 FROM publication_checkpoint WHERE id=1 AND release=OLD.base_release) OR EXISTS(SELECT 1 FROM publication_jobs WHERE release=OLD.release AND state<>'done'))
BEGIN SELECT RAISE(ABORT,'publication not complete'); END;
CREATE TRIGGER publication_checkpoint_advance AFTER UPDATE OF state ON publication_batches
WHEN OLD.state='active' AND NEW.state='done'
BEGIN UPDATE publication_checkpoint SET release=NEW.release WHERE id=1 AND release=OLD.base_release; END;
