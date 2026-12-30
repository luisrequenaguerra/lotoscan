import {publicationClear} from './delivery-fence.mjs';
import {assertGrouping} from './delivery-latency.mjs';
function createDeliveryStore(db,{grouping=120}={}){
 assertGrouping(grouping);
 const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
 const validTime=t=>Number.isSafeInteger(t)&&t>=120&&t<=Number.MAX_SAFE_INTEGER-86400;
 async function claim(installationId,deliveryId,now){
  if(!validId(installationId)||!validId(deliveryId)||!validTime(now))throw Error('invalid delivery claim');
  // Select earliest eligible notice only after the grouping window. INSERT and
  // trigger assigning the exact membership are one atomic SQLite statement.
  const sql="INSERT INTO notification_deliveries(id,installation_id,created_at,cutoff) SELECT ?,n.installation_id,?,n.ready_at+? FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE "+publicationClear+" AND n.installation_id=? AND i.platform='web' AND n.status='queued' AND n.delivery_id IS NULL AND n.ready_at<=? AND n.expires_at>? AND i.expires_at>? AND h.state='closed' ORDER BY n.ready_at,n.ticket_id,n.revision LIMIT 1 ON CONFLICT DO NOTHING RETURNING id";
  const result=await db.prepare(sql).bind(deliveryId,now,grouping,installationId,now-grouping,now,now).all();
  if(result.success!==true||!Array.isArray(result.results)||result.results.length>1)throw Error('claim failed');
  if(result.results.length===0)return null;
  if(result.results[0].id!==deliveryId)throw Error('claim identity mismatch');
  const row=await db.prepare("SELECT id,installation_id,member_count,state FROM notification_deliveries WHERE id=? AND installation_id=?").bind(deliveryId,installationId).first();
  if(!row||row.state!=='prepared'||!Number.isSafeInteger(row.member_count)||row.member_count<1||row.member_count>100)throw Error('invalid claim');
  return {id:row.id,installationId:row.installation_id,count:row.member_count};
 }
 // An observational preflight, not a send authorization. A later dispatcher
 // must atomically transition state, recheck consent and handle in-flight revocation.
 async function inspect(installationId,deliveryId,now){
  if(!validId(installationId)||!validId(deliveryId)||!validTime(now))throw Error('invalid delivery inspection');
  const sql="SELECT d.member_count,(SELECT count(*) FROM notices n JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE n.delivery_id=d.id AND n.installation_id=d.installation_id AND n.status='queued' AND n.expires_at>? AND h.state='closed') AS eligible FROM notification_deliveries d JOIN installations i ON i.id=d.installation_id WHERE "+publicationClear+" AND d.id=? AND d.installation_id=? AND d.state='prepared' AND i.expires_at>?";
  const row=await db.prepare(sql).bind(now,deliveryId,installationId,now).first();
  if(!row||row.member_count<1||row.eligible!==row.member_count)return null;
  return {count:row.member_count};
 }
 return Object.freeze({claim,inspect});
}
export {createDeliveryStore};
