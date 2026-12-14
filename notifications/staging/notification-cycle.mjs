import {notificationReadiness} from './notification-readiness.mjs';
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
   let readiness=await notificationReadiness(db,nowSeconds(),deliveryEnabled);
   if(readiness.publicationDue){
    const pub=await makePublication(env),r=await pub.tick(1);
    result.publication=r.failed?'retry':r.stale?'stale':r.pages||r.finished?'processed':'idle';
    if(deliveryEnabled)readiness=await notificationReadiness(db,nowSeconds(),true);
   }
   if(!deliveryEnabled){result.delivery='disabled';report(result);return result}
   if(readiness.active){result.delivery='publication_pending';report(result);return result}
   if(readiness.deliveryDue){const delivery=await makeDelivery(env);const r=await delivery.tick();result.delivery=r.outcome}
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
