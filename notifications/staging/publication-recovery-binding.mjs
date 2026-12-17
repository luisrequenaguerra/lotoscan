// A narrow internal capability. No public fetch route, no publisher credentials shared.
import {probeWindow,recordRecoveryProbe} from './publication-recovery-probe.mjs';
import {runPersonalDelivery} from './personal-delivery-mode.mjs';
import {createGeneralRecovery,recoveryCron} from './publication-general-recovery.mjs';
function createRecoveryBinding({nowMs=()=>Date.now(),deliver=runPersonalDelivery,report=r=>console.log('publication-fast-delivery',JSON.stringify(r)),recover=createGeneralRecovery({report:r=>console.log('publication-recovery',JSON.stringify(r))})}={}){
 async function recoverPending(scheduledTime,env){
  const now=nowMs(),probe=probeWindow(env,now,scheduledTime);
  if(!probe&&(env?.PUBLICATION_RECOVERY_ENABLED!=='1'||env.PUBLICATION_RECOVERY_SOURCE!=='binding'))return {state:'disabled'};
  if(!Number.isSafeInteger(now)||!Number.isSafeInteger(scheduledTime)||scheduledTime<=0||scheduledTime%600000!==0||scheduledTime>now+60000||now-scheduledTime>300000)return {state:'invalid_slot'};
  if(probe)return recordRecoveryProbe(env,now,scheduledTime);
  // Same guarded D1 path; accepts no release, ticket, operation or URL.
  return recover.run({cron:recoveryCron,source:'binding'},env);
 }
 // Complementary five-minute slots only: the existing even-slot recovery stays intact.
 // No publication processing, credentials, public route or arbitrary ticket input.
 async function deliverPending(scheduledTime,env){
  if(env?.PUBLICATION_FAST_DELIVERY_ENABLED!=='1'||env.PUBLICATION_RECOVERY_ENABLED!=='1'||env.PUBLICATION_RECOVERY_SOURCE!=='binding'||env.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PUBLICATION_PILOT_MODE!=='attested-general-staging'||env.PUBLICATION_INTAKE_ENABLED!=='1')return {state:'disabled'};
  const now=nowMs();
  if(!Number.isSafeInteger(now)||!Number.isSafeInteger(scheduledTime)||scheduledTime<=0||scheduledTime%600000!==300000||scheduledTime>now+60000||now-scheduledTime>300000)return {state:'invalid_slot'};
  // Preserve the selected pilot mode, active-batch, grouping and durable outbox guards.
  try{
   const r=await deliver(env,()=>Math.floor(nowMs()/1000));
   if(['disabled','idle'].includes(r?.state))return {state:r.state};
   if(r?.state!=='processed')throw Error('delivery result invalid');
   report({state:'processed',grouped:r.grouped===true,outcome:r.outcome});
   return {state:'processed'};
  }catch{report({state:'error'});throw Error('fast delivery failed')}
 }
 return Object.freeze({recoverPending,deliverPending});
}
export {createRecoveryBinding};
