// Read-only handoff. The scheduler supplies an already observed main head;
// this module never requests main, dispatches jobs, or touches SELAE.
import {canonicalSlot} from './scheduler-recovery-adapter.mjs';
import {observePublication} from './publication-observer.mjs';
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
async function observeScheduledPublication(event,env,head,{nowMs=()=>Date.now(),fetcher=globalThis.fetch}={}){
 if(env?.NOTIFICATIONS_PUBLICATION_OBSERVE_ENABLED!=='1')return {state:'disabled'};
 const now=nowMs(),slot=canonicalSlot(event,now);
 if(slot===null||slot%600000!==0)return {state:'skip'};
 if(!sha(head))return {state:'review',reason:'invalid_head'};
 try{
  if(typeof env.NOTIFICATIONS_RECOVERY?.observePublication!=='function')return {state:'review',reason:'missing_cursor_binding'};
  const r=await env.NOTIFICATIONS_RECOVERY.observePublication(slot);
  if(r?.state!=='ready'||!sha(r.checkpoint)||!(r.active===null||sha(r.active)&&r.active!==r.checkpoint))return {state:'review',reason:'cursor_unavailable'};
  const observed=await observePublication({enabled:'1',head,checkpoint:r.checkpoint,active:r.active,token:env.GITHUB_READ_TOKEN,now,fetcher});
  return observed.state==='candidate'?{...observed,checkpoint:r.checkpoint}:observed;
 }catch{return {state:'review',reason:'cursor_unavailable'}}
}
// Time-limited observation only. No recurring extra calls beyond this pilot.
// 16 Dec 14:00–23:59 CET; no new cron, writes or workflow dispatch.
const observationStart=Date.parse('2026-12-16T13:00:00Z'),observationEnd=Date.parse('2026-12-16T23:00:00Z');
function schedulePublicationObservation(event,env,ctx,head,{nowMs=()=>Date.now(),report=()=>{},onCandidate=async()=>{},fetcher=(url,init)=>globalThis.fetch(url,init)}={}){
 const now=nowMs();
 if(env?.NOTIFICATIONS_PUBLICATION_OBSERVE_ENABLED!=='1'||!Number.isSafeInteger(now)||now<observationStart||now>=observationEnd)return false;
 const slot=canonicalSlot(event,now);
 if(slot===null||slot%600000!==0||typeof ctx?.waitUntil!=='function')return false;
 try{
  ctx.waitUntil(observeScheduledPublication(event,env,head,{nowMs,fetcher}).then(async r=>{report(r);if(r.state==='candidate')await onCandidate(r,slot)}).catch(()=>{}));
  return true;
 }catch{return false}
}
export {observeScheduledPublication,schedulePublicationObservation};
