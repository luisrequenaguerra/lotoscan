// Isolated staging coordinator. No cron configured and both stages disabled by default.
function createNotificationCycle({makePublication,makeDelivery,nowSeconds,report=()=>{}}){
 async function run(env){
  if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||env.NOTIFICATION_CYCLE_ENABLED!=='1'||!env.NOTIFICATIONS_DB)return null;
  const publicationEnabled=env.PUBLICATION_INTAKE_ENABLED==='1'&&env.PUBLICATION_EXECUTION_ENABLED==='1';
  const deliveryEnabled=publicationEnabled&&env.PERSONAL_DELIVERY_ENABLED==='1';
  if(!publicationEnabled)return null;
  const db=env.NOTIFICATIONS_DB;
  const result={publication:'idle',delivery:'idle'};
  try{
   const guard=await db.prepare("SELECT environment FROM notification_test_guard WHERE id=1").first();
   if(guard?.environment!=='lotoscan-notifications-staging-v1')throw Error('guard');
   const now=nowSeconds();
   if(!Number.isSafeInteger(now)||now<120)throw Error('clock');
   const ready=await db.prepare("SELECT 1 AS due FROM publication_batches b WHERE b.state='active' AND b.superseded_by IS NULL AND (NOT EXISTS(SELECT 1 FROM publication_jobs j WHERE j.release=b.release AND j.state<>'done') OR EXISTS(SELECT 1 FROM publication_jobs j WHERE j.release=b.release AND ((j.state='queued' AND j.available_at<=?) OR (j.state='leased' AND j.lease_until<=?)))) LIMIT 1").bind(now,now).first();
   if(ready){
    const pub=await makePublication(env),r=await pub.tick(1);
    result.publication=r.failed?'retry':r.stale?'stale':r.pages||r.finished?'processed':'idle';
   }
   if(!deliveryEnabled){result.delivery='disabled';report(result);return result}
   // Do not deliver while known publication work is incomplete, including retries.
   const active=await db.prepare("SELECT 1 AS active FROM publication_batches WHERE state='active' AND superseded_by IS NULL LIMIT 1").first();
   if(active){result.delivery='publication_pending';report(result);return result}
   const at=nowSeconds();
   const due=await db.prepare("SELECT 1 AS due WHERE EXISTS(SELECT 1 FROM notification_deliveries WHERE (state='prepared' AND available_at<=? AND attempts<4) OR (state='dispatching' AND dispatch_until<=?)) OR EXISTS(SELECT 1 FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE n.status='queued' AND n.delivery_id IS NULL AND n.ready_at<=? AND n.expires_at>? AND i.expires_at>? AND i.platform='web' AND h.state='closed' AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=n.installation_id AND d.state IN ('prepared','dispatching')))").bind(at,at,at-120,at,at).first();
   if(due){const delivery=await makeDelivery(env);const r=await delivery.tick();result.delivery=r.outcome}
   report(result);return result;
  }catch{report({error:true});return null}
 }
 function afterIntake(result,env,ctx){
  if(env?.NOTIFICATION_CYCLE_ENABLED!=='1'||env.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PUBLICATION_INTAKE_ENABLED!=='1'||env.PUBLICATION_EXECUTION_ENABLED!=='1'||![200,202].includes(result?.status)||result.body?.ok!==true||result.body.state!=='active'||typeof ctx?.waitUntil!=='function')return false;
  ctx.waitUntil(run(env));return true;
 }
 return Object.freeze({run,afterIntake});
}
export {createNotificationCycle};
