// Copy into the existing scheduler branch only during coordinated integration.
const cron='*/5 * * * *';
async function recoverNotifications(event,env,{nowMs=()=>Date.now()}={}){
 if(env?.NOTIFICATIONS_RECOVERY_ENABLED!=='1')return {state:'disabled'};
 const slot=event?.scheduledTime,now=nowMs();
 if(event?.cron!==cron||!Number.isSafeInteger(slot)||slot<=0||slot%600000!==0||!Number.isSafeInteger(now)||slot>now+60000||now-slot>300000)return {state:'skip'};
 try{
  if(typeof env.NOTIFICATIONS_RECOVERY?.recoverPending!=='function')return {state:'missing_binding'};
  const r=await env.NOTIFICATIONS_RECOVERY.recoverPending(slot);
  if(['disabled','idle','invalid_slot'].includes(r?.state))return {state:r.state};
  if(!['processed','retry_pending'].includes(r?.state)||!['pages','failed','stale','finished'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0&&r[k]<=1))return {state:'invalid_response'};
  return {state:r.state,pages:r.pages,failed:r.failed,stale:r.stale,finished:r.finished};
 }catch{return {state:'binding_unavailable'}}
}
// Isolate the task from all result-planning paths. Disabled costs no binding calls.
function scheduleNotificationRecovery(event,env,ctx,{report=()=>{},nowMs=()=>Date.now()}={}){
 if(env?.NOTIFICATIONS_RECOVERY_ENABLED!=='1')return false;
 if(typeof ctx?.waitUntil!=='function')return false;
 try{
  ctx.waitUntil(recoverNotifications(event,env,{nowMs}).then(r=>{if(r.state!=='skip'&&r.state!=='idle')report(r)}).catch(()=>{}));
  return true;
 }catch{return false}
}
export {recoverNotifications,scheduleNotificationRecovery};
