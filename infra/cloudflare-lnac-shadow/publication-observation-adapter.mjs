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
  return observePublication({enabled:'1',head,checkpoint:r.checkpoint,active:r.active,token:env.GITHUB_READ_TOKEN,now,fetcher});
 }catch{return {state:'review',reason:'cursor_unavailable'}}
}
export {observeScheduledPublication};
