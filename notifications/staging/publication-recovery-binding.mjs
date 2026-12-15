// A narrow internal capability. No public fetch route, no publisher credentials shared.
import {probeWindow,recordRecoveryProbe} from './publication-recovery-probe.mjs';
import {createGeneralRecovery,recoveryCron} from './publication-general-recovery.mjs';
function createRecoveryBinding({nowMs=()=>Date.now(),recover=createGeneralRecovery({report:r=>console.log('publication-recovery',JSON.stringify(r))})}={}){
 async function recoverPending(scheduledTime,env){
  const now=nowMs(),probe=probeWindow(env,now,scheduledTime);
  if(!probe&&(env?.PUBLICATION_RECOVERY_ENABLED!=='1'||env.PUBLICATION_RECOVERY_SOURCE!=='binding'))return {state:'disabled'};
  if(!Number.isSafeInteger(now)||!Number.isSafeInteger(scheduledTime)||scheduledTime<=0||scheduledTime%600000!==0||scheduledTime>now+60000||now-scheduledTime>300000)return {state:'invalid_slot'};
  if(probe)return recordRecoveryProbe(env,now,scheduledTime);
  // Same guarded D1 path; accepts no release, ticket, operation or URL.
  return recover.run({cron:recoveryCron,source:'binding'},env);
 }
 return Object.freeze({recoverPending});
}
export {createRecoveryBinding};
