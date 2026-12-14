import {notificationReadiness} from './notification-readiness.mjs';
// Authenticated read-only preflight. Never return credentials, IDs or receipts.
function createActivationCheck(nowSeconds){
 return async function check(db){
  const guard=await db.prepare("SELECT environment FROM notification_test_guard WHERE id=1").first();
  if(guard?.environment!=='lotoscan-notifications-staging-v1')throw Error('guard');
  const required=['notice_recheck_receipts','notice_draw_routes','publication_checkpoint','publication_jobs','publication_batches','publication_replacements','notification_deliveries','ticket_heads','pending_tickets','installations','notices','draw_routes','installation_renew_pending','publication_invalidate_queued','notice_recheck_terminal','notice_consumes_pending','head_monotonic','dispatch_terminal'];
  const slots=required.map(()=>'?').join(',');
  const meta=await db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name IN ("+slots+") AND type IN ('table','trigger')").bind(...required).first();
  if(meta?.n!==required.length)return {ok:false,checks:{guard:true,schema:false}};
  const row=await db.prepare("SELECT NOT EXISTS(SELECT 1 FROM installations) AS empty_installations,NOT EXISTS(SELECT 1 FROM publication_checkpoint) AS empty_checkpoint,NOT EXISTS(SELECT 1 FROM publication_batches) AS empty_batches,NOT EXISTS(SELECT 1 FROM publication_jobs) AS empty_jobs,NOT EXISTS(SELECT 1 FROM publication_replacements) AS empty_replacements,NOT EXISTS(SELECT 1 FROM notice_recheck_receipts) AS empty_rechecks").first();
  const readiness=await notificationReadiness(db,nowSeconds(),true);
  const checks={guard:true,schema:true,emptyInstallations:row?.empty_installations===1,emptyPublication:row?.empty_checkpoint===1&&row?.empty_batches===1&&row?.empty_jobs===1&&row?.empty_replacements===1,emptyRechecks:row?.empty_rechecks===1,idle:!readiness.active&&!readiness.publicationDue&&!readiness.deliveryDue};
  return {ok:Object.values(checks).every(Boolean),checks};
 }
}
export {createActivationCheck};
