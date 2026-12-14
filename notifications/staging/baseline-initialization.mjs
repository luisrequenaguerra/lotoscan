import {createActivationCheck} from './activation-check.mjs';
import {createPagesPublicationReader} from './pages-publication-reader.mjs';
// Explicit staging cut-off. Pages run 49367241502 and CI 49375915652
// confirmed this release before the operator's remote activation check.
const pilotBaseline='c681f9d9d4b7c6472660297543676de67a14269a';
function createBaselineInitialization({nowSeconds,verifyPublished=release=>createPagesPublicationReader({release,fetcher:(...args)=>globalThis.fetch(...args)}).assertPublished()}){
 const check=createActivationCheck(nowSeconds);
 return async function initialize(env){
  if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||!env.NOTIFICATIONS_DB||['PUBLICATION_INTAKE_ENABLED','PUBLICATION_EXECUTION_ENABLED','NOTIFICATION_CYCLE_ENABLED','PERSONAL_DELIVERY_ENABLED','NOTIFICATION_RECOVERY_ENABLED','NOTIFICATION_CLEANUP_ENABLED'].some(k=>env[k]==='1'))return {ok:false,error:'activation_flags_enabled'};
  const db=env.NOTIFICATIONS_DB;
  const empty="NOT EXISTS(SELECT 1 FROM installations) AND NOT EXISTS(SELECT 1 FROM publication_batches) AND NOT EXISTS(SELECT 1 FROM publication_jobs) AND NOT EXISTS(SELECT 1 FROM publication_replacements) AND NOT EXISTS(SELECT 1 FROM notice_recheck_receipts)";
  const guard="EXISTS(SELECT 1 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1')";
  const existing=await db.prepare("SELECT release,CASE WHEN "+empty+" AND "+guard+" THEN 1 ELSE 0 END AS safe FROM publication_checkpoint WHERE id=1").first();
  if(existing)return existing.release===pilotBaseline&&existing.safe===1?{ok:true,checkpoint:pilotBaseline,duplicate:true}:{ok:false,error:'existing_state'};
  if(!(await check(db)).ok)return {ok:false,error:'preflight_failed'};
  await verifyPublished(pilotBaseline);
  // One conditional insert rechecks isolation and emptiness after network I/O.
  // Never update or delete a checkpoint, or silently change the cut-off.
  const r=await db.prepare("INSERT INTO publication_checkpoint(id,release) SELECT 1,? WHERE "+guard+" AND "+empty+" ON CONFLICT(id) DO NOTHING RETURNING release").bind(pilotBaseline).all();
  if(r?.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('baseline write');
  if(r.results[0]?.release===pilotBaseline)return {ok:true,checkpoint:pilotBaseline,duplicate:false};
  const after=await db.prepare("SELECT release,CASE WHEN "+empty+" AND "+guard+" THEN 1 ELSE 0 END AS safe FROM publication_checkpoint WHERE id=1").first();
  return after?.release===pilotBaseline&&after.safe===1?{ok:true,checkpoint:pilotBaseline,duplicate:true}:{ok:false,error:'existing_state'};
 };
}
export {createBaselineInitialization,pilotBaseline};
