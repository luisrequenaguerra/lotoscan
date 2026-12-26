// LAB ONLY. Experimental cohort gate. Not wired to any dispatcher or migration.
// One public dependency signature is evaluated once, rather than once per pass.
// Stale signatures are safe but must eventually be pruned with a bounded policy.
const schema=`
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
`;
// Explicit readiness of every dependency, not chronological ordering.
// A correction to an earlier draw immediately invalidates the cohort.
const ready=`WITH ready_cohorts AS MATERIALIZED (
 SELECT r.dependencies,120+(
  SELECT max(g.published_at) FROM json_each(r.dependencies) d
  JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':')
  JOIN lab_group_publications g ON g.draw_key=e.draw_key AND g.epoch=e.epoch
 ) AS due
 FROM lab_pass_cohort_routes r WHERE r.draw_key=?
 AND NOT EXISTS(SELECT 1 FROM json_each(r.dependencies) d
  LEFT JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':')
  LEFT JOIN lab_group_publications g ON g.draw_key=e.draw_key AND g.epoch=e.epoch
  WHERE e.epoch IS NULL OR e.ready<>1 OR g.published_at IS NULL)
)`;
const eligible=` FROM ready_cohorts c CROSS JOIN lab_pass p INDEXED BY lab_pass_cohort_pending
 JOIN lab_installations i ON i.id=p.owner
 WHERE p.dependencies=c.dependencies AND p.state='pending' AND p.attempts<4
 AND i.enabled=1 AND i.expires_at>?
 AND NOT EXISTS(SELECT 1 FROM lab_mixed_jobs j WHERE j.owner=p.owner)`;
const nextSql=ready+" SELECT min(max(p.available_at,c.due)) AS due"+eligible;
const pageSql=ready+" SELECT p.owner,min(max(p.available_at,c.due)) AS due"+eligible+
 " AND p.available_at<=? AND c.due<=? GROUP BY p.owner ORDER BY due,p.owner LIMIT ?";
export {schema,nextSql,pageSql};
