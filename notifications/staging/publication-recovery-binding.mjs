// A narrow internal capability. No public fetch route, no publisher credentials shared.
import {createGeneralRecovery,recoveryCron} from './publication-general-recovery.mjs';
function createRecoveryBinding({nowMs=()=>Date.now(),recover=createGeneralRecovery({report:r=>console.log('publication-recovery',JSON.stringify(r))})}={}){
 async function recoverPending(scheduledTime,env){
  if(env?.PUBLICATION_RECOVERY_ENABLED!=='1'||env.PUBLICATION_RECOVERY_SOURCE!=='binding')return {state:'disabled'};
  const now=nowMs();
  if(!Number.isSafeInteger(now)||!Number.isSafeInteger(scheduledTime)||scheduledTime<=0||scheduledTime%600000!==0||scheduledTime>now+60000||now-scheduledTime>300000)return {state:'invalid_slot'};
  // Same guarded D1 path; accepts no release, ticket, operation or URL.
  return recover.run({cron:recoveryCron,source:'binding'},env);
 }
 return Object.freeze({recoverPending});
}
export {createRecoveryBinding};
