-- LAB ONLY. Additive remote pilot schema. Never execute in production/staging.
-- Keep legacy lab_expired_work for the previously deployed measurements.
-- No backfill: the pilot uses new synthetic draws and installations only.

CREATE TABLE IF NOT EXISTS lab_pass_cohort_routes(
 draw_key TEXT NOT NULL, dependencies TEXT NOT NULL CHECK(json_valid(dependencies)),
 PRIMARY KEY(draw_key,dependencies)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS lab_pass_cohort_pending ON lab_pass(dependencies,available_at,owner,ticket_id)
 WHERE state='pending' AND attempts<4;
CREATE TRIGGER IF NOT EXISTS lab_cohort_insert AFTER INSERT ON lab_pass WHEN NEW.state='pending'
BEGIN
 INSERT OR IGNORE INTO lab_pass_cohort_routes SELECT replace(value,':date:',':'),NEW.dependencies FROM json_each(NEW.dependencies);
END;
CREATE TRIGGER IF NOT EXISTS lab_cohort_revision AFTER UPDATE OF dependencies ON lab_pass WHEN NEW.state='pending'
BEGIN
 INSERT OR IGNORE INTO lab_pass_cohort_routes SELECT replace(value,':date:',':'),NEW.dependencies FROM json_each(NEW.dependencies);
END;
CREATE INDEX IF NOT EXISTS lab_ordinary_global_expiry ON lab_owner_draw(lease_until,owner,lease) WHERE state='dispatching';
