// Only normalize the scheduler input; the receiver still requires a canonical slot.
const cron='*/5 * * * *',step=300000,interval=600000;
const fastStart=Date.parse('2026-12-17T19:00:00Z'),fastEnd=Date.parse('2026-12-17T23:30:00Z');
const nextFastStart=Date.parse('2026-12-18T19:00:00Z'),nextFastEnd=Date.parse('2026-12-18T23:30:00Z');
const fastWindow=t=>(t>=fastStart&&t<fastEnd)||(t>=nextFastStart&&t<nextFastEnd);
const probeStart=Date.parse('2026-12-15T08:00:00Z'),probeEnd=Date.parse('2026-12-15T12:00:00Z');
const probeActive=(env,now)=>env?.NOTIFICATIONS_RECOVERY_PROBE==='1'&&env.NOTIFICATIONS_RECOVERY_ENABLED==='0'&&Number.isSafeInteger(now)&&now>=probeStart&&now<probeEnd;
const enabled=(env,now)=>env?.NOTIFICATIONS_RECOVERY_ENABLED==='1'||probeActive(env,now);
function canonicalSlot(event,now){
 const raw=event?.scheduledTime;
 if(event?.cron!==cron||!Number.isSafeInteger(now)||!Number.isSafeInteger(raw)||raw<=0)return null;
 // Runtime contract is epoch milliseconds. The observed invocation log
 // used seconds, so accept that representation only after freshness checks.
 const stamp=raw<100000000000?raw*1000:raw;
 if(!Number.isSafeInteger(stamp)||stamp>now+60000||now-stamp>step)return null;
 const slot=Math.floor(stamp/step)*step;
 // Actual event at 08:50:14Z was not aligned to the minute. Never
 // round forward, never reinterpret an odd five-minute slot as an even one.
 if(stamp-slot>=60000||now-slot>step)return null;
 return slot;
}
async function recoverNotifications(event,env,{nowMs=()=>Date.now()}={}){
 const now=nowMs();
 if(!enabled(env,now))return {state:'disabled'};
 const slot=canonicalSlot(event,now);
 if(slot===null)return {state:'invalid_schedule'};
 if(slot%interval!==0){
  // Additional delivery-only slot. Never run publication recovery here.
  if(env?.NOTIFICATIONS_FAST_DELIVERY_ENABLED!=='1'||env.NOTIFICATIONS_RECOVERY_ENABLED!=='1'||!fastWindow(now)||!fastWindow(slot))return {state:'skip'};
  try{
   if(typeof env.NOTIFICATIONS_RECOVERY?.deliverPending!=='function')return {state:'missing_binding'};
   const r=await env.NOTIFICATIONS_RECOVERY.deliverPending(slot);
   if(['disabled','idle','invalid_slot'].includes(r?.state))return {state:r.state};
   return r?.state==='processed'?{state:'fast_delivery_processed'}:{state:'invalid_response'};
  }catch{return {state:'binding_unavailable'}}
 }
 const probe=probeActive(env,now);
 if(probe&&(slot<probeStart||slot>=probeEnd))return {state:'disabled'};
 try{
  if(typeof env.NOTIFICATIONS_RECOVERY?.recoverPending!=='function')return {state:'missing_binding'};
  const r=await env.NOTIFICATIONS_RECOVERY.recoverPending(slot);
  if(r?.state==='probe_ok')return {state:probe?'probe_ok':'invalid_response'};
  if(['disabled','idle','invalid_slot'].includes(r?.state))return {state:r.state};
  if(probe||!['processed','retry_pending'].includes(r?.state)||!['pages','failed','stale','finished'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0&&r[k]<=1))return {state:'invalid_response'};
  return {state:r.state,pages:r.pages,failed:r.failed,stale:r.stale,finished:r.finished};
 }catch{return {state:'binding_unavailable'}}
}
function scheduleNotificationRecovery(event,env,ctx,{report=()=>{},nowMs=()=>Date.now()}={}){
 if(!enabled(env,nowMs()))return false;
 if(typeof ctx?.waitUntil!=='function'){report({state:'missing_context'});return false}
 try{
  ctx.waitUntil(recoverNotifications(event,env,{nowMs}).then(r=>{if(r.state!=='skip'&&(r.state!=='idle'||(env.NOTIFICATIONS_RECOVERY_ENABLED==='1'&&nowMs()<probeEnd)))report(r)}).catch(()=>{}));
  return true;
 }catch{return false}
}
export {recoverNotifications,scheduleNotificationRecovery,canonicalSlot};
