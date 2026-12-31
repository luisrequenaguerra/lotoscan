import {publicationClear} from './delivery-fence.mjs';
import {createDeliveryStore} from './delivery-store.mjs';
import {createDispatchStore} from './dispatch-store.mjs';
import {createDispatchPolicy} from './dispatch-policy.mjs';
import {createPersonalSender} from './personal-sender.mjs';
import {assertGrouping} from './delivery-latency.mjs';
import {partitionPredicate} from './delivery-partitions.mjs';
// Internal bounded pump. No scheduled or HTTP entrypoint.
function createDeliveryPump({db,send,nowSeconds,randomToken,canSend=()=>true,parallel=1,grouping=120,trace=()=>{},partition=null,serialLimit=4}){
 if(!Number.isInteger(serialLimit)||serialLimit<1||serialLimit>4)throw Error('delivery serial budget');
 assertGrouping(grouping);
 const lane=partitionPredicate('n.installation_id',partition);
 if(!Number.isInteger(parallel)||parallel<1||parallel>4)throw Error('delivery parallel budget');
 const group=createDeliveryStore(db,{grouping}),dispatch=createDispatchPolicy({store:createDispatchStore(db,{partition}),send,nowSeconds,randomToken,canSend,trace});
 async function tick(){
  const now=nowSeconds();
  if(!canSend(now))return {grouped:false,outcome:'idle',quiet:true};
  const row=await db.prepare("SELECT n.installation_id FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE "+publicationClear+" AND n.status='queued' AND n.delivery_id IS NULL AND n.ready_at<=? AND n.expires_at>? AND i.expires_at>? AND i.platform='web' AND h.state='closed'"+lane+" AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=n.installation_id AND d.state IN ('prepared','dispatching')) ORDER BY n.ready_at,n.installation_id LIMIT 1").bind(now-grouping,now,now).first();
  const grouped=row?await group.claim(row.installation_id,randomToken(),now):null;
  return {grouped:!!grouped,outcome:await dispatch.tick()};
 }
 // Paid profile only: prepare distinct installations, then reserve/send
 // concurrently using the existing atomic dispatch and final consent fence.
 // Never create another outbox, nor retry an ambiguous provider response.
 async function wave(){
  const now=nowSeconds();
  if(!canSend(now))return ['idle'];
  const candidates=await db.prepare("SELECT n.installation_id,min(n.ready_at) AS first_ready FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE "+publicationClear+" AND n.status='queued' AND n.delivery_id IS NULL AND n.ready_at<=? AND n.expires_at>? AND i.expires_at>? AND i.platform='web' AND h.state='closed'"+lane+" AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=n.installation_id AND d.state IN ('prepared','dispatching')) GROUP BY n.installation_id ORDER BY first_ready,n.installation_id LIMIT ?").bind(now-grouping,now,now,parallel).all();
  if(candidates?.success!==true||!Array.isArray(candidates.results)||candidates.results.length>parallel)throw Error('delivery discovery');
  for(const row of candidates.results){
   if(!canSend(nowSeconds()))break;
   await group.claim(row.installation_id,randomToken(),nowSeconds());
  }
  const results=await Promise.allSettled(Array.from({length:parallel},()=>dispatch.tick()));
  return results.map(r=>r.status==='fulfilled'?r.value:'unconfirmed');
 }
 // Bound the idle-publication delivery work independently of the number of
 // registered devices. Each iteration reauthorizes exactly one owner/group.
 // A retry scheduled for the future does not block the other owners.
 async function drain(){
  const outcomes=[],start=nowSeconds();
  if(parallel>1){
   // Two waves at most, with at most four concurrent sends per wave.
   for(let i=0;i<2;i++){
    if(i>0&&nowSeconds()-start>=20)break;
    const batch=await wave();outcomes.push(...batch);
    if(batch.includes('unconfirmed')||batch.every(x=>x==='idle'))break;
   }
   return {attempted:outcomes.filter(x=>x!=='idle').length,sent:outcomes.filter(x=>x==='sent').length,outcomes};
  }
  for(let i=0;i<serialLimit;i++){
   if(i>0&&nowSeconds()-start>=20)break;
   const result=await tick();
   outcomes.push(result.outcome);
   if(result.outcome==='idle'||result.outcome==='unconfirmed')break;
  }
  return {attempted:outcomes.filter(x=>x!=='idle').length,sent:outcomes.filter(x=>x==='sent').length,outcomes};
 }
 return Object.freeze({tick,drain});
}
function createPersonalDeliveryPump({db,openSubscription,pushDeps,nowSeconds,randomToken,canSend,parallel,grouping,trace,partition,serialLimit}){
 return createDeliveryPump({db,send:createPersonalSender({openSubscription,pushDeps}),nowSeconds,randomToken,canSend,parallel,grouping,trace,partition,serialLimit});
}
export {createDeliveryPump,createPersonalDeliveryPump};
