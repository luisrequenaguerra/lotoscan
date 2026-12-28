// LAB ONLY. Select the lower-write protocol for ordinary-only plans.
// Both protocols retain their own atomic reservation and final consent fence.
// Not yet connected to the queue: direct leases need global discovery/recovery.
import {createGroupReserve} from './compact-group-reserve.mjs';
import {createMixedReserve} from './compact-mixed-reserve.mjs';
function createHybridReserve({db,nowSeconds}){
 function protocols(adapter){
  const direct=createGroupReserve({db:adapter,nowSeconds,coexistMixed:true});
  const mixed=createMixedReserve({db:adapter,nowSeconds});
  async function reserve(owner,ordinary,passes,lease){
   if(!Array.isArray(passes))throw Error('pass plan');
   const kind=passes.length?'mixed':'ordinary';
   const job=kind==='mixed'?await mixed.reserve(owner,ordinary,passes,lease):await direct.reserve(owner,ordinary,lease);
   return job?{...job,kind}:null;
  }
  function select(job){
   if(job?.kind==='ordinary')return direct;
   if(job?.kind==='mixed')return mixed;
   throw Error('job kind');
  }
  function authorized(job){return select(job).authorized(job)}
  function settle(job,outcome,retryAfter=0){
   const store=select(job);
   if(outcome==='expired'&&job.kind==='ordinary')return direct.expire(job.owner,job.lease);
   // Match the mixed protocol's conservative invalid-retry behavior.
   if(!Number.isSafeInteger(retryAfter)||retryAfter<0||retryAfter>86400){
    if(outcome==='retry429')outcome='unknown';retryAfter=0;
   }
   return store.settle(job,outcome,retryAfter);
  }
  return {reserve,authorized,settle};
 }
 const normal=protocols(db);
 async function wave(items,invoke){
  if(!Array.isArray(items)||items.length<1||items.length>6)throw Error('wave size');
  const pending=[];
  function collect(sql,args,first){
   return new Promise((resolve,reject)=>pending.push({statement:db.prepare(sql).bind(...args),first,resolve,reject}));
  }
  const collector=protocols({prepare(sql){return {bind:(...args)=>({all:()=>collect(sql,args,false),first:()=>collect(sql,args,true)})}}});
  const work=Promise.allSettled(items.map(async item=>invoke(collector,item)));
  let failure=null;
  try{
   if(pending.length!==items.length)throw Error('wave statement count');
   const results=await db.batch(pending.map(x=>x.statement));
   if(!Array.isArray(results)||results.length!==pending.length||results.some(x=>x.success!==true||!Array.isArray(x.results)))throw Error('wave response');
   pending.forEach((p,i)=>p.resolve(p.first?results[i].results[0]??null:results[i]));
  }catch(error){failure=error;pending.forEach(p=>p.reject(error))}
  const settled=await work;
  if(failure||settled.some(x=>x.status!=='fulfilled'))throw Error('hybrid batch uncertain or aborted');
  return settled.map(x=>x.value);
 }
 function reserveWave(items){
  if(!Array.isArray(items)||new Set(items.map(x=>x.owner)).size!==items.length)throw Error('duplicate wave owner');
  return wave(items,(p,x)=>p.reserve(x.owner,x.ordinary,x.passes,x.lease));
 }
 function settleWave(items){
  if(!Array.isArray(items)||new Set(items.map(x=>x.job.owner)).size!==items.length)throw Error('duplicate wave settlement');
  return wave(items,(p,x)=>p.settle(x.job,x.outcome,x.retryAfter));
 }
 return Object.freeze({...normal,reserveWave,settleWave});
}
export {createHybridReserve};
