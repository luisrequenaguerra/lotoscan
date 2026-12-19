// Permanent production handoff, isolated from lottery scheduling and staging.
import {canonicalSlot} from './scheduler-recovery-adapter.mjs';
import {observePublication} from './publication-observer.mjs';
import {makePublicationOrder} from './publication-dispatch.mjs';
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const valid=s=>s?.state==='ready'&&sha(s.checkpoint)&&(s.active===null||sha(s.active)&&s.active!==s.checkpoint)&&typeof s.deliveryDue==='boolean';
const enabled=env=>env?.NOTIFICATIONS_PRODUCTION_ENABLED==='1';
const dispatchEnabled=env=>enabled(env)&&env.NOTIFICATIONS_PRODUCTION_DISPATCH_ENABLED==='1';
async function candidate(env,head,s,now,fetcher){
 if(!valid(s))return {state:'review',reason:'cursor_unavailable'};
 const r=await observePublication({enabled:'1',head,checkpoint:s.checkpoint,active:s.active,token:env.GITHUB_READ_TOKEN,now,fetcher});
 return r.state==='candidate'?{...r,checkpoint:s.checkpoint}:r;
}
function startProductionCycle(event,env,ctx,{clock=()=>Date.now(),report=()=>{},fetcher=globalThis.fetch,onOrder=async()=>{}}={}){
 const slot=canonicalSlot(event,clock());
 if(!enabled(env)||slot===null||slot%600000!==0||typeof ctx?.waitUntil!=='function')return ()=>{};
 const recovery=Promise.resolve().then(()=>env.NOTIFICATIONS_PRODUCTION.cycle(slot)).catch(()=>({state:'unavailable'}));
 ctx.waitUntil(recovery.then(s=>{
  if(!valid(s)){report({state:'cursor_unavailable'});return}
  // Commissioning: prove idle RPC without data exposure or extra work. After
  // dispatch activation, retain only an hourly idle heartbeat and active work.
  if(!dispatchEnabled(env)||slot%3600000===0||s.recovery!=='idle'||s.cleanup!=='skip')report({state:'ready',recovery:s.recovery,cleanup:s.cleanup});
 }).catch(()=>{}));
 let used=false;
 return head=>{
  if(used||!dispatchEnabled(env)||!sha(head))return;
  used=true;
  ctx.waitUntil(recovery.then(async s=>{
   if(canonicalSlot(event,clock())!==slot)return;
   const r=await candidate(env,head,s,clock(),fetcher);
   if(r.state!=='idle'&&r.state!=='busy')report(r);
   const order=makePublicationOrder(r,head,slot,clock());
   if(order)await onOrder(order);
  }).catch(()=>report({state:'observer_unavailable'})));
 };
}
async function revalidateProduction(order,env,{clock=()=>Date.now(),fetcher=globalThis.fetch}={}){
 if(!dispatchEnabled(env))return {state:'disabled'};
 if(canonicalSlot({cron:'*/5 * * * *',scheduledTime:order.slot},clock())!==order.slot)return {state:'skip'};
 try{
  // Read only: a second tick or cleanup is never triggered by revalidation.
  const s=await env.NOTIFICATIONS_PRODUCTION.status(order.slot);
  return candidate(env,order.head,s,clock(),fetcher);
 }catch{return {state:'review',reason:'cursor_unavailable'}}
}
export {startProductionCycle,revalidateProduction};
