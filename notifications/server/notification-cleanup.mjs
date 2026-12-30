import {createCompactBridgeRuntime} from './compact-bridge-runtime.mjs';
// Production-only, bounded expiration cleanup. Never renew a device or read
// receipt plaintext. Heads remain until installation expiry for replay safety.
function createNotificationCleanup({nowSeconds,report=()=>{}}){
 async function run(env){
  if(env?.LOTOSCAN_ENV!=='notifications-production-v1'||env.NOTIFICATIONS_CLEANUP_ENABLED!=='1'||!env.NOTIFICATIONS_DB)return null;
  try{
   const db=env.NOTIFICATIONS_DB,now=nowSeconds();
   if(!Number.isSafeInteger(now)||now<0)throw Error('clock');
   const guard=await db.prepare("SELECT environment FROM notification_production_guard WHERE id=1").first();
   if(guard?.environment!=='lotoscan-notifications-production-v1')throw Error('guard');
   const compact=createCompactBridgeRuntime({env,nowSeconds});
   // Restore groups containing expired members so the original bounded
   // cleanup can close each expired revision without discarding live siblings.
   if(compact)await compact.restore({expired:true});
   const q=(sql,...args)=>db.prepare(sql).bind(...args);
   const out=await db.batch([
    q("DELETE FROM installations WHERE id IN (SELECT id FROM installations WHERE expires_at<=? ORDER BY expires_at,id LIMIT 10) RETURNING id",now),
    q("DELETE FROM pending_tickets WHERE rowid IN (SELECT rowid FROM pending_tickets WHERE expires_at<=? ORDER BY expires_at,rowid LIMIT 25) RETURNING ticket_id",now),
    q("DELETE FROM notices WHERE rowid IN (SELECT rowid FROM notices WHERE expires_at<=? ORDER BY expires_at,rowid LIMIT 25) RETURNING ticket_id",now),
    q("DELETE FROM notice_recheck_receipts WHERE rowid IN (SELECT rowid FROM notice_recheck_receipts WHERE notice_expires_at<=? OR receipt_expires_at<=? ORDER BY notice_expires_at,rowid LIMIT 25) RETURNING ticket_id",now,now),
    q("DELETE FROM notification_deliveries WHERE id IN (SELECT d.id FROM notification_deliveries d WHERE d.state IN ('sent','stopped','cancelled') AND NOT EXISTS(SELECT 1 FROM notices n WHERE n.delivery_id=d.id) ORDER BY d.created_at,d.id LIMIT 25) RETURNING id")
   ]);
   if(!Array.isArray(out)||out.length!==5||out.some(r=>r.success!==true||!Array.isArray(r.results)))throw Error('cleanup');
   const [installations,pending,notices,copies,deliveries]=out.map(r=>r.results.length);
   const result={installations,pending,notices,copies,deliveries,more:installations===10||[pending,notices,copies,deliveries].some(n=>n===25)};
   report(result);return result;
  }catch{report({error:true});return null}
 }
 return Object.freeze({run});
}
export {createNotificationCleanup};
