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
// Alternative bounded page for large READY cohorts. Select at most 32
// eligible receipts per signature via its partial index; deduplicate owners
// afterwards. May return a short page if one owner has many receipts.
// Order within a cohort is available_at, owner, ticket_id (not the old
// global tie order when several availability times precede publication).
// Final reservation/authorization remains mandatory. This does not bound
// scans over ineligible rows, number of signatures, or repeated no-progress.
const indexed=` FROM lab_pass p INDEXED BY lab_pass_cohort_pending
 JOIN lab_installations i ON i.id=p.owner
 WHERE p.dependencies=c.dependencies AND p.state='pending' AND p.attempts<4
 AND i.enabled=1 AND i.expires_at>?
 AND NOT EXISTS(SELECT 1 FROM lab_mixed_jobs j WHERE j.owner=p.owner)`;
const indexedOrder=" ORDER BY p.available_at,p.owner,p.ticket_id";
const boundedNextSql=ready+" SELECT min((SELECT max(p.available_at,c.due)"+indexed+indexedOrder+" LIMIT 1)) AS due FROM ready_cohorts c";
const boundedPageSql=ready+` SELECT json_extract(j.value,'$.owner') AS owner,
 min(max(json_extract(j.value,'$.available'),c.due)) AS due
 FROM ready_cohorts c CROSS JOIN json_each((
 SELECT json_group_array(json_object('owner',owner,'available',available_at))
 FROM (SELECT p.owner,p.available_at`+indexed+
 " AND p.available_at<=? AND c.due<=?"+indexedOrder+
 " LIMIT 32))) j GROUP BY owner ORDER BY due,owner LIMIT ?";
const maintenanceSchema="CREATE INDEX lab_pass_cohort_live ON lab_pass(dependencies) WHERE state IN('pending','dispatching');";
// A cohort with no pending pass is harmless but must not accumulate forever.
// Prune by exact indexed signature, with a bounded keyset scan. Callers must
// persist the cursor and restart from the beginning after reaching the end.
// The conditional delete rechecks pending state atomically; registration
// restores route rows by trigger before a new pass can become visible.
function createCohortMaintenance(db){
 const q=(s,...a)=>db.prepare(s).bind(...a);
 async function prune(cursor=null,limit=20){
  if(!Number.isInteger(limit)||limit<1||limit>20||cursor!==null&&
   (typeof cursor.draw_key!=='string'||typeof cursor.dependencies!=='string'))throw Error('cohort maintenance limit');
  const page=await q("SELECT draw_key,dependencies FROM lab_pass_cohort_routes WHERE (draw_key,dependencies)>(?,?) ORDER BY draw_key,dependencies LIMIT ?",cursor?.draw_key??'',cursor?.dependencies??'',limit).all();
  if(!page.success||!Array.isArray(page.results))throw Error('cohort maintenance page');
  let removed=0;
  for(const row of page.results){
   // Dispatching passes can return to pending after an explicit 429.
   // Preserve their catalog too; never delete a route that they may need.
   const r=await q("DELETE FROM lab_pass_cohort_routes WHERE draw_key=? AND dependencies=? AND NOT EXISTS(SELECT 1 FROM lab_pass INDEXED BY lab_pass_cohort_live WHERE dependencies=? AND state IN('pending','dispatching')) RETURNING draw_key",row.draw_key,row.dependencies,row.dependencies).all();
   if(!r.success||!Array.isArray(r.results)||r.results.length>1)throw Error('cohort maintenance delete');
   removed+=r.results.length;
  }
  return {scanned:page.results.length,removed,cursor:page.results.length===limit?page.results.at(-1):null};
 }
 return Object.freeze({prune});
}
export {schema,nextSql,pageSql,boundedNextSql,boundedPageSql,maintenanceSchema,createCohortMaintenance};
