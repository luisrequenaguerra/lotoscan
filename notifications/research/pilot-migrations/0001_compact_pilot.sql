-- ONLY fresh isolated compact pilot D1, never production or existing lab.
-- Dedicated synthetic D1 only. NEVER apply to production or staging.

CREATE TABLE lab_draw_epoch(draw_key TEXT PRIMARY KEY,epoch INTEGER NOT NULL,ready INTEGER NOT NULL CHECK(ready IN(0,1))) WITHOUT ROWID;
CREATE TABLE lab_owner_draw(
 draw_key TEXT NOT NULL REFERENCES lab_draw_epoch(draw_key),owner TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),cipher TEXT,epoch INTEGER,
 state TEXT NOT NULL CHECK(state IN('pending','prepared','dispatching','sent','stopped','revoked')),
 lease TEXT,lease_until INTEGER,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 4),
 available_at INTEGER NOT NULL DEFAULT 0 CHECK(available_at>=0),
 blocked_epoch INTEGER,
 PRIMARY KEY(draw_key,owner),
 CHECK((state='dispatching')=(lease IS NOT NULL AND lease_until IS NOT NULL)),
 CHECK((state IN('sent','stopped','revoked'))=(cipher IS NULL))
) WITHOUT ROWID;
-- Partial indexes are a LAB trade-off: extra index writes, fewer scans.
-- Keep terminal receipts out of the active-work index.
CREATE INDEX lab_due_work ON lab_owner_draw(draw_key,available_at,owner) WHERE state IN('pending','prepared') AND attempts<4;
CREATE INDEX lab_expired_work ON lab_owner_draw(draw_key,lease_until,owner) WHERE state='dispatching';


CREATE TABLE lab_installations(
 id TEXT PRIMARY KEY, credential_hash TEXT NOT NULL, endpoint_cipher TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation>0),
 expires_at INTEGER NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN(0,1))
) WITHOUT ROWID;
CREATE INDEX lab_installation_expiry ON lab_installations(expires_at,id);
CREATE INDEX lab_group_owner ON lab_owner_draw(owner,draw_key);


CREATE TRIGGER lab_consent_revoked AFTER UPDATE OF enabled ON lab_installations
WHEN NEW.enabled=0 AND OLD.enabled=1
BEGIN
 UPDATE lab_owner_draw SET state='revoked',cipher=NULL,lease=NULL,lease_until=NULL
 WHERE owner=NEW.id AND state IN('pending','prepared','dispatching');
END;


CREATE TABLE lab_pass(
 owner TEXT NOT NULL,ticket_id TEXT NOT NULL,revision INTEGER NOT NULL,
 dependencies TEXT NOT NULL CHECK(json_valid(dependencies)),
 cipher TEXT,state TEXT NOT NULL CHECK(state IN('pending','dispatching','sent','stopped','revoked')),
 evidence TEXT,lease TEXT,lease_until INTEGER,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 4),
 available_at INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(owner,ticket_id),
 CHECK((state='dispatching')=(lease IS NOT NULL AND lease_until IS NOT NULL)),
 CHECK((state IN('sent','stopped','revoked'))=(cipher IS NULL))
) WITHOUT ROWID;
CREATE TRIGGER lab_pass_revoke AFTER UPDATE OF enabled ON lab_installations
WHEN NEW.enabled=0 AND OLD.enabled=1 BEGIN
 UPDATE lab_pass SET state='revoked',cipher=NULL,evidence=NULL,lease=NULL,lease_until=NULL
 WHERE owner=NEW.id AND state IN('pending','dispatching');
END;


CREATE TABLE lab_group_publications(
 draw_key TEXT PRIMARY KEY REFERENCES lab_draw_epoch(draw_key),
 epoch INTEGER NOT NULL CHECK(epoch>0),
 published_at INTEGER NOT NULL CHECK(published_at>0)
) WITHOUT ROWID;


CREATE TABLE lab_pass_routes(
 draw_key TEXT NOT NULL, owner TEXT NOT NULL, ticket_id TEXT NOT NULL,
 PRIMARY KEY(draw_key,owner,ticket_id),
 FOREIGN KEY(owner,ticket_id) REFERENCES lab_pass(owner,ticket_id) ON DELETE CASCADE
) WITHOUT ROWID;
CREATE INDEX lab_pass_route_owner ON lab_pass_routes(owner,ticket_id);
CREATE TRIGGER lab_pass_routes_insert AFTER INSERT ON lab_pass WHEN NEW.state='pending'
BEGIN
 INSERT INTO lab_pass_routes SELECT replace(value,':date:',':'),NEW.owner,NEW.ticket_id FROM json_each(NEW.dependencies);
END;
CREATE TRIGGER lab_pass_routes_update AFTER UPDATE OF dependencies ON lab_pass WHEN NEW.state='pending'
BEGIN
 DELETE FROM lab_pass_routes WHERE owner=NEW.owner AND ticket_id=NEW.ticket_id;
 INSERT INTO lab_pass_routes SELECT replace(value,':date:',':'),NEW.owner,NEW.ticket_id FROM json_each(NEW.dependencies);
END;
CREATE TRIGGER lab_pass_routes_terminal AFTER UPDATE OF state ON lab_pass WHEN NEW.state IN('sent','stopped','revoked')
BEGIN
 DELETE FROM lab_pass_routes WHERE owner=NEW.owner AND ticket_id=NEW.ticket_id;
END;


CREATE TABLE lab_mixed_jobs(
 lease TEXT PRIMARY KEY,owner TEXT NOT NULL UNIQUE,
 generation INTEGER NOT NULL,endpoint_cipher TEXT NOT NULL,
 ordinary_count INTEGER NOT NULL,pass_count INTEGER NOT NULL,
 lease_until INTEGER NOT NULL,plan TEXT,
 max_attempts INTEGER NOT NULL DEFAULT 0 CHECK(max_attempts BETWEEN 0 AND 4),
 outcome TEXT CHECK(outcome IN('accepted','unsent','retry429','unknown','expired')),
 retry_at INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE TRIGGER lab_mixed_claim AFTER INSERT ON lab_mixed_jobs
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM lab_owner_draw WHERE owner=NEW.owner AND state='dispatching')
 OR EXISTS(SELECT 1 FROM lab_pass WHERE owner=NEW.owner AND state='dispatching')
 THEN RAISE(ABORT,'mixed stale') END;
 UPDATE lab_owner_draw SET state='dispatching',
 epoch=(SELECT json_extract(j.value,'$.epoch') FROM json_each(NEW.plan,'$.ordinary') j WHERE json_extract(j.value,'$.draw')=lab_owner_draw.draw_key),
 lease=NEW.lease,lease_until=NEW.lease_until,attempts=attempts+1
 WHERE owner=NEW.owner AND state='pending' AND attempts<4 AND available_at<=NEW.lease_until-120
 AND EXISTS(SELECT 1 FROM json_each(NEW.plan,'$.ordinary') j JOIN lab_draw_epoch e ON e.draw_key=lab_owner_draw.draw_key
 WHERE json_extract(j.value,'$.draw')=lab_owner_draw.draw_key
 AND json_extract(j.value,'$.revision')=lab_owner_draw.revision AND json_extract(j.value,'$.cipher')=lab_owner_draw.cipher
 AND json_extract(j.value,'$.epoch')=e.epoch AND e.ready=1 AND (blocked_epoch IS NULL OR blocked_epoch<>e.epoch));
 SELECT CASE WHEN changes()<>NEW.ordinary_count THEN RAISE(ABORT,'mixed stale') END;
 UPDATE lab_pass SET state='dispatching',lease=NEW.lease,lease_until=NEW.lease_until,attempts=attempts+1,
 evidence=(SELECT json_extract(j.value,'$.evidence') FROM json_each(NEW.plan,'$.passes') j WHERE json_extract(j.value,'$.ticketId')=lab_pass.ticket_id)
 WHERE owner=NEW.owner AND state='pending' AND attempts<4 AND available_at<=NEW.lease_until-120
 AND EXISTS(SELECT 1 FROM json_each(NEW.plan,'$.passes') j WHERE json_extract(j.value,'$.ticketId')=lab_pass.ticket_id
 AND json_extract(j.value,'$.revision')=lab_pass.revision AND json_extract(j.value,'$.cipher')=lab_pass.cipher
 AND json_array_length(lab_pass.dependencies)=json_array_length(j.value,'$.evidence')
 AND NOT EXISTS(SELECT 1 FROM json_each(lab_pass.dependencies) d WHERE NOT EXISTS(
 SELECT 1 FROM json_each(j.value,'$.evidence') v JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':')
 WHERE json_extract(v.value,'$.key')=d.value AND json_extract(v.value,'$.epoch')=e.epoch AND e.ready=1)));
 SELECT CASE WHEN changes()<>NEW.pass_count THEN RAISE(ABORT,'mixed stale') END;
 UPDATE lab_mixed_jobs SET plan=NULL,max_attempts=max(coalesce((SELECT max(attempts) FROM lab_owner_draw WHERE owner=NEW.owner AND lease=NEW.lease),0),coalesce((SELECT max(attempts) FROM lab_pass WHERE owner=NEW.owner AND lease=NEW.lease),0)) WHERE lease=NEW.lease;
END;
-- Settlement is atomic across both stores. A missing member rolls back all
-- mutations. Never retry a request with an ambiguous provider outcome.
CREATE TRIGGER lab_mixed_finish AFTER UPDATE OF outcome ON lab_mixed_jobs
WHEN NEW.outcome IS NOT NULL AND OLD.outcome IS NULL
BEGIN
 UPDATE lab_owner_draw SET
 state=CASE WHEN NEW.outcome='accepted' THEN 'sent' WHEN NEW.outcome IN('unsent','retry429') THEN 'pending' ELSE 'stopped' END,
 cipher=CASE WHEN NEW.outcome IN('unsent','retry429') THEN cipher ELSE NULL END,
 epoch=CASE WHEN NEW.outcome IN('unsent','retry429') THEN NULL ELSE epoch END,
 lease=NULL,lease_until=NULL,available_at=NEW.retry_at,
 attempts=max(0,attempts-(NEW.outcome='unsent'))
 WHERE owner=NEW.owner AND lease=NEW.lease AND state='dispatching';
 SELECT CASE WHEN changes()<>NEW.ordinary_count THEN RAISE(ABORT,'mixed settlement stale') END;
 UPDATE lab_pass SET
 state=CASE WHEN NEW.outcome='accepted' THEN 'sent' WHEN NEW.outcome IN('unsent','retry429') THEN 'pending' ELSE 'stopped' END,
 cipher=CASE WHEN NEW.outcome IN('unsent','retry429') THEN cipher ELSE NULL END,
 evidence=NULL,lease=NULL,lease_until=NULL,available_at=NEW.retry_at,
 attempts=max(0,attempts-(NEW.outcome='unsent'))
 WHERE owner=NEW.owner AND lease=NEW.lease AND state='dispatching';
 SELECT CASE WHEN changes()<>NEW.pass_count THEN RAISE(ABORT,'mixed settlement stale') END;
 DELETE FROM lab_mixed_jobs WHERE lease=NEW.lease;
END;
CREATE TRIGGER lab_mixed_revoke AFTER UPDATE OF enabled ON lab_installations
WHEN NEW.enabled=0 AND OLD.enabled=1 BEGIN
 DELETE FROM lab_mixed_jobs WHERE owner=NEW.id;
END;

CREATE INDEX lab_mixed_expiry ON lab_mixed_jobs(lease_until,owner);

CREATE TABLE lab_pass_cohort_routes(
 draw_key TEXT NOT NULL, dependencies TEXT NOT NULL CHECK(json_valid(dependencies)),
 PRIMARY KEY(draw_key,dependencies)
) WITHOUT ROWID;
CREATE INDEX lab_pass_cohort_pending ON lab_pass(dependencies,available_at,owner,ticket_id)
 WHERE state='pending' AND attempts<4;
CREATE TRIGGER lab_cohort_insert AFTER INSERT ON lab_pass WHEN NEW.state='pending'
BEGIN
 INSERT OR IGNORE INTO lab_pass_cohort_routes SELECT replace(value,':date:',':'),NEW.dependencies FROM json_each(NEW.dependencies);
END;
CREATE TRIGGER lab_cohort_revision AFTER UPDATE OF dependencies ON lab_pass WHEN NEW.state='pending'
BEGIN
 INSERT OR IGNORE INTO lab_pass_cohort_routes SELECT replace(value,':date:',':'),NEW.dependencies FROM json_each(NEW.dependencies);
END;

CREATE INDEX lab_ordinary_global_expiry ON lab_owner_draw(lease_until,owner,lease) WHERE state='dispatching';
CREATE TABLE lab_quota_day(
 day TEXT PRIMARY KEY,
 writes INTEGER NOT NULL CHECK(writes>=0),
 reads INTEGER NOT NULL CHECK(reads>=0),
 queue_ops INTEGER NOT NULL CHECK(queue_ops>=0)
) WITHOUT ROWID;
CREATE TABLE compact_pilot_guard(id INTEGER PRIMARY KEY CHECK(id=1),environment TEXT NOT NULL CHECK(environment='compact-pilot-v1'),state TEXT NOT NULL CHECK(state IN('empty','enrolled','queued','started','sent','failed')),nonce TEXT);
INSERT INTO compact_pilot_guard VALUES(1,'compact-pilot-v1','empty',NULL);
