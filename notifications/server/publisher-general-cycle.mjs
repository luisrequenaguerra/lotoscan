// Production-only publisher cycle. A successful response never forces a checkpoint.
// Each invocation discovers the current public release and resumes durable work.
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const reason=s=>['result_quality','sports_identity','horse_complement_missing'].includes(s);
function checkedStatus(s){
 if(s?.ok!==true||s.protocol!=='lotoscan-production-publication-v1'||typeof s.deliveryDue!=='boolean'||!sha(s.checkpoint)||!(s.active===null||sha(s.active)&&s.active!==s.checkpoint)||!Array.isArray(s.carry)||s.carry.length>256)throw Error('production publisher not ready');
 const seen=new Set();
 for(const x of s.carry){
  if(!x||! /^(BONO|LAPR|EMIL|EDMS|ELGR|LAQU|QGOL|LOTU|QUPL|LNAC):\d{4}-\d{2}-\d{2}$/.test(x.key)||typeof x.drawId!=='string'||!/^\d{10}$/.test(x.drawId)||!reason(x.reason)||seen.has(x.key))throw Error('invalid carry');
  seen.add(x.key);
 }
 return s;
}
function createGeneralPublisher({getStatus,latestRelease,buildAttested,submit,tick,nowSeconds,maxTicks=9}){
 if(!Number.isInteger(maxTicks)||maxTicks<1||maxTicks>9)throw Error('invalid tick budget');
 async function run({budget=maxTicks,onTick=()=>{}}={}){
  if(!Number.isInteger(budget)||budget<0||budget>maxTicks)throw Error('invalid remaining tick budget');
  let s=checkedStatus(await getStatus());
  const target=await latestRelease();
  if(!sha(target))throw Error('no confirmed deployment');
  const start=s.checkpoint;
  let submitted=false,events=null,ticks=0,pages=0;
  const summary=state=>({ok:state==='done',state,from:start,target,checkpoint:s.checkpoint,active:s.active,carry:s.carry.length,submitted,events,ticks,pages});
  if(target===s.checkpoint){
   if(s.active!==null)throw Error('deployment index behind active release');
   // A notice may become due only after the grouping interval, even when
   // no new release exists. The existing recovery caller can drain one
   // bounded delivery without downloading unchanged result artifacts.
   if(s.deliveryDue&&budget>0){
    ticks++;onTick();s=checkedStatus(await tick());
    if(s.checkpoint!==target||s.active!==null)throw new PublicationRetry('publication changed concurrently');
   }
   return summary('done');
  }
  if(target!==s.active){
   const old=s.active;
   const body=await buildAttested(s.checkpoint,target,nowSeconds(),old,s.carry);
   if(body?.v!==2||body.op!=='submit'||body.plan?.from!==s.checkpoint||body.plan.to!==target||!Array.isArray(body.plan.events)||!Array.isArray(body.plan.blocked)||!Array.isArray(body.plan.conflicts)||body.plan.conflicts.length||(body.proof?.supersedes??null)!==old)throw Error('invalid general plan');
   events=body.plan.events.length;
   if(events>8)throw Error('production event budget exceeded');
   const accepted=await submit(body);
   if(accepted?.ok!==true||!['active','done'].includes(accepted.state)||typeof accepted.duplicate!=='boolean')throw Error('general submit rejected');
   submitted=true;
   s=checkedStatus(await getStatus());
  }
  // An active matching release already has its original durable proof.
  // Never rebuild that proof with a newly combined carry on retry.
  if(s.checkpoint===target&&s.active===null)return summary('done');
  if(s.checkpoint!==start||s.active!==target)throw new PublicationRetry('publication changed concurrently');
  while(ticks<budget){
   ticks++;onTick();s=checkedStatus(await tick());
   const r=s.result;
   if(!r||!['pages','failed','stale','finished'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0&&r[k]<=1))throw Error('invalid tick result');
   pages+=r.pages;
   if(s.checkpoint===target&&s.active===null)return summary('done');
   if(s.checkpoint!==start||s.active!==target)throw new PublicationRetry('publication changed concurrently');
   if(r.failed||r.stale||r.pages===0&&r.finished===0)break;
  }
  // Lease/backoff and retry state stay in D1. No tight polling.
  return summary('pending');
 }
 return Object.freeze({run});
}
// Retry an ambiguous transport or a moving checkpoint only by reading state again.
class PublicationRetry extends Error {}
async function runWithRecovery(publisher,{wait,report=()=>{},maxTicks=9}){
 if(!Number.isInteger(maxTicks)||maxTicks<1||maxTicks>9)throw Error('invalid recovery budget');
 let attemptedTicks=0;
 for(let attempt=0;attempt<2;attempt++){
  try{
   const result=await publisher.run({budget:maxTicks-attemptedTicks,onTick:()=>{attemptedTicks++}});
   return {...result,attempts:attempt+1,attemptedTicks};
  }catch(error){
   if(!(error instanceof PublicationRetry)||attempt===1)throw error;
   report('Re-read durable checkpoint after ambiguous response or concurrent update');
   await wait(2000);
  }
 }
}
export {createGeneralPublisher,PublicationRetry,runWithRecovery};
