import {publicationClear} from './delivery-fence.mjs';
import {createDeliveryStore} from './delivery-store.mjs';
import {createDispatchStore} from './dispatch-store.mjs';
import {createDispatchPolicy} from './dispatch-policy.mjs';
import {createPersonalSender} from './personal-sender.mjs';
// Internal bounded pump. No scheduled or HTTP entrypoint.
function createDeliveryPump({db,send,nowSeconds,randomToken,canSend=()=>true}){
 const group=createDeliveryStore(db),dispatch=createDispatchPolicy({store:createDispatchStore(db),send,nowSeconds,randomToken,canSend});
 async function tick(){
  const now=nowSeconds();
  if(!canSend(now))return {grouped:false,outcome:'idle',quiet:true};
  const row=await db.prepare("SELECT n.installation_id FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE "+publicationClear+" AND n.status='queued' AND n.delivery_id IS NULL AND n.ready_at<=? AND n.expires_at>? AND i.expires_at>? AND i.platform='web' AND h.state='closed' AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=n.installation_id AND d.state IN ('prepared','dispatching')) ORDER BY n.ready_at,n.installation_id LIMIT 1").bind(now-120,now,now).first();
  const grouped=row?await group.claim(row.installation_id,randomToken(),now):null;
  return {grouped:!!grouped,outcome:await dispatch.tick()};
 }
 // Bound the idle-publication delivery work independently of the number of
 // registered devices. Each iteration reauthorizes exactly one owner/group.
 // A retry scheduled for the future does not block the other owners.
 async function drain(){
  const outcomes=[],start=nowSeconds();
  for(let i=0;i<4;i++){
   if(i>0&&nowSeconds()-start>=20)break;
   const result=await tick();
   outcomes.push(result.outcome);
   if(result.outcome==='idle'||result.outcome==='unconfirmed')break;
  }
  return {attempted:outcomes.filter(x=>x!=='idle').length,sent:outcomes.filter(x=>x==='sent').length,outcomes};
 }
 return Object.freeze({tick,drain});
}
function createPersonalDeliveryPump({db,openSubscription,pushDeps,nowSeconds,randomToken,canSend}){
 return createDeliveryPump({db,send:createPersonalSender({openSubscription,pushDeps}),nowSeconds,randomToken,canSend});
}
export {createDeliveryPump,createPersonalDeliveryPump};
