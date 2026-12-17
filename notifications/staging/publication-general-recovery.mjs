// Recovery of already accepted staging publications only. No polling of result sources.
import {runPersonalDelivery} from './personal-delivery-mode.mjs';
import {generalPublication} from './publication-general-staging.mjs';
const recoveryCron='*/10 * * * *';
const validKey=k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k);
const dueSql="SELECT EXISTS(SELECT 1 FROM publication_batches b WHERE b.state='active' AND b.superseded_by IS NULL AND (NOT EXISTS(SELECT 1 FROM publication_jobs j WHERE j.release=b.release AND j.state<>'done') OR EXISTS(SELECT 1 FROM publication_jobs j WHERE j.release=b.release AND j.state='queued' AND j.available_at<=?) OR EXISTS(SELECT 1 FROM publication_jobs j WHERE j.release=b.release AND j.state='leased' AND j.lease_until<=?))) AS due, EXISTS(SELECT 1 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1') AS guarded";
function createGeneralRecovery({nowSeconds=()=>Math.floor(Date.now()/1000),runTick=(env,now)=>generalPublication({v:1,op:'tick'},env,{webcrypto:crypto,fetcher:globalThis.fetch,nowSeconds:now}),report=()=>{},runDelivery=runPersonalDelivery}={}){
 async function run(event,env){
  const source=event?.source??'cron';
  if(!['cron','binding'].includes(source)||source!==(env?.PUBLICATION_RECOVERY_SOURCE??'cron'))return {state:'disabled'};
  if(event?.cron!==recoveryCron||env?.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PUBLICATION_PILOT_MODE!=='attested-general-staging'||env.PUBLICATION_INTAKE_ENABLED!=='1'||env.PUBLICATION_RECOVERY_ENABLED!=='1')return {state:'disabled'};
  try{
   const keys=[env.PUBLICATION_INTAKE_KEY,env.PUBLICATION_SIGNING_KEY,env.RECEIPT_ENCRYPTION_KEY,env.STAGING_SECRET];
   if(!env.NOTIFICATIONS_DB||!keys.every(validKey)||new Set(keys).size!==4)throw Error('recovery configuration');
   const now=nowSeconds();if(!Number.isSafeInteger(now)||now<0)throw Error('recovery clock');
   // One indexed D1 read on idle or backoff, no writes, no external fetch.
   const row=await env.NOTIFICATIONS_DB.prepare(dueSql).bind(now,now).first();
   if(row?.guarded!==1||![0,1].includes(row?.due))throw Error('recovery guard');
   if(row.due===0){
    const delivery=await runDelivery(env,nowSeconds);
    if(delivery.state==='processed'){
     report({state:env.PERSONAL_REAL_PILOT_DELIVERY_ENABLED==='1'?'real_pilot_delivery':'demo_delivery',grouped:delivery.grouped,outcome:delivery.outcome});
     return {state:'processed',pages:0,failed:0,stale:0,finished:0};
    }
    return {state:'idle'};
   }
   // Same general staging checks, attested reader, lease and checkpoint as signed tick.
   const r=await runTick(env,nowSeconds),p=r?.body?.result;
   if(r?.status!==200||r.body?.ok!==true||r.body?.migrationReady!==true||!p||!['pages','failed','stale','finished'].every(k=>Number.isSafeInteger(p[k])&&p[k]>=0&&p[k]<=1))throw Error('recovery tick rejected');
   const result={state:p.failed?'retry_pending':'processed',pages:p.pages,failed:p.failed,stale:p.stale,finished:p.finished};
   report(result);return result;
  }catch{report({state:'error'});throw Error('general recovery failed')}
 }
 return Object.freeze({run});
}
export {createGeneralRecovery,recoveryCron};
