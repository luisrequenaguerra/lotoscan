// Production-only durable dispatch. No network or automatic invocation.
import {productionGuard,publicationClear} from './delivery-fence.mjs';
import {partitionPredicate} from './delivery-partitions.mjs';
function createDispatchStore(db,{partition=null}={}){
 const lane=partitionPredicate('installation_id',partition);
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 async function rows(sql,...args){const r=await q(sql,...args).all();if(r.success!==true||!Array.isArray(r.results))throw Error('dispatch storage');return r.results}
 const eligible="member_count>0 AND member_count=(SELECT count(*) FROM notices n JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE n.delivery_id=notification_deliveries.id AND n.installation_id=notification_deliveries.installation_id AND n.status='queued' AND n.expires_at>? AND h.state='closed') AND EXISTS(SELECT 1 FROM installations i WHERE i.id=notification_deliveries.installation_id AND i.platform='web' AND i.expires_at>?)";
 async function reserve(token,now){
  if(!/^[a-f0-9]{32}$/.test(token)||!Number.isSafeInteger(now)||now<120)throw Error('invalid reservation');
  // Expired ambiguous sends are terminal, never reclaimed.
  await rows("UPDATE notification_deliveries SET state='stopped',dispatch_token=NULL,dispatch_until=NULL WHERE id IN (SELECT id FROM notification_deliveries WHERE "+productionGuard+" AND state='dispatching' AND dispatch_until<=?"+lane+" LIMIT 25)",now);
  const r=await rows("UPDATE notification_deliveries SET state='dispatching',dispatch_token=?,dispatch_until=?,attempts=attempts+1 WHERE id=(SELECT id FROM notification_deliveries WHERE "+publicationClear+" AND state='prepared' AND available_at<=? AND attempts<4"+lane+" ORDER BY available_at,created_at,id LIMIT 1) RETURNING id,installation_id,attempts,dispatch_token",token,now+120,now);
  return r[0]??null;
 }
 async function authorize(job,now){
  const r=await rows("UPDATE notification_deliveries SET dispatch_until=dispatch_until WHERE id=? AND state='dispatching' AND dispatch_token=? AND attempts=? AND dispatch_until>? AND "+eligible+" AND "+publicationClear+" RETURNING id,installation_id,member_count,(SELECT endpoint_cipher FROM installations WHERE id=notification_deliveries.installation_id) AS endpoint_cipher,(SELECT group_concat(ticket_id,',') FROM (SELECT ticket_id FROM notices WHERE delivery_id=notification_deliveries.id AND installation_id=notification_deliveries.installation_id AND status='queued' ORDER BY ticket_id)) AS member_ids",job.id,job.dispatch_token,job.attempts,now,now,now);
  if(r[0])return {id:r[0].id,installationId:r[0].installation_id,count:r[0].member_count,endpointCipher:r[0].endpoint_cipher,ticketIds:typeof r[0].member_ids==='string'?r[0].member_ids.split(','):[]};
  // Release still-valid members for regrouping when one member was edited.
  const statements=[q("UPDATE notices SET delivery_id=NULL WHERE delivery_id=? AND status='queued' AND EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.id=? AND d.state='dispatching' AND d.dispatch_token=? AND d.attempts=? AND d.dispatch_until>? AND "+productionGuard+")",job.id,job.id,job.dispatch_token,job.attempts,now),q("UPDATE notification_deliveries SET state='cancelled',dispatch_token=NULL,dispatch_until=NULL WHERE id=? AND state='dispatching' AND dispatch_token=? AND attempts=? AND dispatch_until>? AND "+productionGuard,job.id,job.dispatch_token,job.attempts,now)];
  const out=await db.batch(statements);if(out.some(x=>x.success!==true))throw Error('dispatch cancellation');return null;
 }
 async function beforeSend(job,authorized,now){
  if(authorized?.id!==job.id||authorized.installationId!==job.installation_id||typeof authorized.endpointCipher!=='string')return false;
  const r=await q("SELECT id,(SELECT group_concat(ticket_id,',') FROM (SELECT ticket_id FROM notices WHERE delivery_id=notification_deliveries.id AND installation_id=notification_deliveries.installation_id AND status='queued' ORDER BY ticket_id)) AS member_ids FROM notification_deliveries WHERE id=? AND state='dispatching' AND dispatch_token=? AND attempts=? AND dispatch_until>? AND member_count=? AND (SELECT endpoint_cipher FROM installations WHERE id=notification_deliveries.installation_id)=? AND "+eligible+" AND "+publicationClear,job.id,job.dispatch_token,job.attempts,now+15,authorized.count,authorized.endpointCipher,now,now).first();
  return !!r&&Array.isArray(authorized.ticketIds)&&r.member_ids===authorized.ticketIds.join(',');
 }
 async function cancelBeforeSend(job,now){
  const fence="id=? AND state='dispatching' AND dispatch_token=? AND attempts=? AND dispatch_until>? AND "+productionGuard;
  const args=[job.id,job.dispatch_token,job.attempts,now];
  const out=await db.batch([
   q("UPDATE notices SET delivery_id=NULL WHERE delivery_id=? AND status='queued' AND expires_at>? AND EXISTS(SELECT 1 FROM ticket_heads h WHERE h.installation_id=notices.installation_id AND h.ticket_id=notices.ticket_id AND h.revision=notices.revision AND h.state='closed') AND EXISTS(SELECT 1 FROM installations i WHERE i.id=notices.installation_id AND i.platform='web' AND i.expires_at>?) AND EXISTS(SELECT 1 FROM notification_deliveries WHERE "+fence+")",job.id,now,now,...args),
   q("UPDATE notification_deliveries SET state='cancelled',dispatch_token=NULL,dispatch_until=NULL WHERE "+fence+" RETURNING id",...args)
  ]);
  if(out.some(r=>r.success!==true)||!Array.isArray(out[1]?.results))throw Error('cancellation failed');
  return out[1].results.length===1;
 }
 async function settle(job,state,now,next,authorized=null){
  if(!['sent','retry','stopped','invalid_endpoint'].includes(state))throw Error('invalid settlement');
  if(state==='retry'&&(!Number.isSafeInteger(next)||next<=now||job.attempts>=4))throw Error('invalid retry');
  if(state==='invalid_endpoint'){
   if(authorized?.id!==job.id||authorized.installationId!==job.installation_id||typeof authorized.endpointCipher!=='string')throw Error('missing endpoint proof');
   // Revoke only the exact encrypted subscription used by a still-owned send.
   // Deletion cascades to its receipts, routes and notices. A changed endpoint
   // survives; only the old delivery is stopped.
   const fence="id=? AND state='dispatching' AND dispatch_token=? AND attempts=? AND dispatch_until>? AND "+productionGuard;
   const args=[job.id,job.dispatch_token,job.attempts,now];
   const out=await db.batch([
    q("DELETE FROM installations WHERE id=? AND endpoint_cipher=? AND platform='web' AND EXISTS(SELECT 1 FROM notification_deliveries WHERE installation_id=installations.id AND "+fence+") RETURNING id",job.installation_id,authorized.endpointCipher,...args),
    q("UPDATE notification_deliveries SET state='stopped',dispatch_token=NULL,dispatch_until=NULL WHERE "+fence+" RETURNING id",...args)
   ]);
   if(out.length!==2||out.some(r=>r.success!==true||!Array.isArray(r.results)))throw Error('revocation failed');
   return out.some(r=>r.results.length===1);
  }
  const r=await rows("UPDATE notification_deliveries SET state=?,available_at=?,dispatch_token=NULL,dispatch_until=NULL WHERE id=? AND state='dispatching' AND dispatch_token=? AND attempts=? AND dispatch_until>? AND "+productionGuard+" RETURNING id",state==='retry'?'prepared':state==='invalid_endpoint'?'stopped':state,next??0,job.id,job.dispatch_token,job.attempts,now);
  return r.length===1;
 }
 return Object.freeze({reserve,authorize,beforeSend,cancelBeforeSend,settle});
}
export {createDispatchStore};
