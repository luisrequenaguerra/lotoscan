// LAB ONLY. One owner, one shared transport, for ordinary and multi-date
// receipts. Never run with the older independent dispatchers.
import {planGroup} from './compact-group-plan.mjs';
function createMixedDispatch({db,store,reservations,snapshot,cipher,policy,evaluateForDraw,loadEvidence,nowSeconds,randomToken,send,batchDiscovery=false,observePhase=null}){
 const q=(s,...a)=>db.prepare(s).bind(...a);
 async function all(s,...a){const r=await q(s,...a).all();if(!r.success||!Array.isArray(r.results))throw Error('mixed discovery');return r.results}
 const busySql='SELECT 1 AS busy FROM lab_mixed_jobs WHERE owner=?';
 const ordinarySql="SELECT p.draw_key AS draw,p.owner,p.revision,p.cipher,p.state,p.available_at AS availableAt,e.epoch,g.published_at AS readyAt FROM lab_owner_draw p INDEXED BY lab_group_owner JOIN lab_draw_epoch e USING(draw_key) JOIN lab_group_publications g ON g.draw_key=e.draw_key AND g.epoch=e.epoch JOIN lab_installations i ON i.id=p.owner WHERE p.owner=? AND i.enabled=1 AND i.expires_at>? AND p.state='pending' AND p.attempts<4 AND p.available_at<=? AND e.ready=1 AND g.published_at<=? AND (p.blocked_epoch IS NULL OR p.blocked_epoch<>e.epoch) ORDER BY g.published_at,p.draw_key LIMIT 10";
 const passSql="SELECT p.*, (SELECT max(g.published_at) FROM json_each(p.dependencies) d JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':') JOIN lab_group_publications g ON g.draw_key=e.draw_key AND g.epoch=e.epoch) AS readyAt FROM lab_pass p JOIN lab_installations i ON i.id=p.owner WHERE p.owner=? AND i.enabled=1 AND i.expires_at>? AND p.state='pending' AND p.attempts<4 AND p.available_at<=? AND NOT EXISTS(SELECT 1 FROM json_each(p.dependencies) d LEFT JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':') LEFT JOIN lab_group_publications g ON g.draw_key=e.draw_key AND g.epoch=e.epoch WHERE e.epoch IS NULL OR e.ready<>1 OR g.published_at IS NULL OR g.published_at>?) ORDER BY readyAt,p.ticket_id LIMIT 10";
 function checkedRows(result){
  if(result?.success!==true||!Array.isArray(result.results))throw Error('mixed discovery batch');
  return result.results;
 }
 // Read-only prefetch: one D1 batch per wave instead of three
 // independent round trips per owner. The final reservation and
 // per-owner authorization still validate current state and epochs.
 async function discoverWave(owners){
  const t=nowSeconds();
  if(!Number.isSafeInteger(t)||t<=0||owners.some(owner=>typeof owner!=='string'||!/^[a-f0-9]{32}$/.test(owner)))throw Error('discovery identities');
  const statements=owners.flatMap(owner=>[q(busySql,owner),q(ordinarySql,owner,t,t,t),q(passSql,owner,t,t,t)]);
  const results=await db.batch(statements);
  if(!Array.isArray(results)||results.length!==statements.length)throw Error('discovery batch shape');
  const rows=results.map(checkedRows);
  return owners.map((owner,i)=>({owner,t,busy:rows[i*3].length>0,ordinary:rows[i*3+1],passes:rows[i*3+2]}));
 }
 async function prepare(owner,prefetched=null){
  if(typeof owner!=='string'||!/^[a-f0-9]{32}$/.test(owner))throw Error('owner');
  const t=prefetched?.t??nowSeconds();
  if(prefetched&&prefetched.owner!==owner)throw Error('discovery owner');
  if(!Number.isSafeInteger(t)||t<=0)throw Error('clock');
  const rows=[];let blocked=0,incompletePasses=0;
  if(prefetched?prefetched.busy:await q(busySql,owner).first())return {state:'busy'};
  const ordinary=prefetched?prefetched.ordinary:await all(ordinarySql,owner,t,t,t);
  for(const row of ordinary){
   const members=await snapshot.open(owner,row.draw,row.revision,row.cipher);
   const evaluate=await evaluateForDraw(row.draw,row.epoch),checked=await evaluate(members);
   if(!Array.isArray(checked)||checked.length!==members.length||!checked.every((r,i)=>r?.ticketId===members[i].ticketId&&r.revision===members[i].revision))throw Error('checker identity');
   if(!checked.every(r=>['won','lost','matched_unpaid'].includes(r.state))){if(await store.blockIncomplete(row.draw,row))blocked++;continue}
   rows.push({...row,kind:'ordinary',ready:true,members:checked});
  }
  // An abono becomes ready at the latest publication of its dependencies.
  // A missing result or publication timestamp cannot delay ordinary tickets.
  const passes=prefetched?prefetched.passes:await all(passSql,owner,t,t,t);
  for(const row of passes){
   const ticketId=row.ticket_id,record=await cipher.open(row.cipher,{installationId:owner,ticketId,revision:row.revision,purpose:'receipt'});
   const dep=policy.dependencies(record);
   if(!dep||JSON.stringify(dep.keys)!==row.dependencies)return {state:'unsupported',blocked};
   const {epochs,trustedSnapshot}=await loadEvidence(dep.keys);
   const checked=policy.check({record,ticketId,revision:row.revision,epochs,trustedSnapshot});
   if(checked.state!=='ready'){incompletePasses++;continue}
   rows.push({kind:'pass',owner,draw:'pass:'+ticketId,ticketId,revision:row.revision,epoch:1,cipher:row.cipher,evidence:checked.evidence,ready:true,readyAt:row.readyAt,availableAt:row.available_at,state:'pending',members:[{ticketId,state:checked.resultState}]});
  }
  const plan=planGroup({owner,rows,now:nowSeconds()});
  if(plan.state!=='ready')return {...plan,blocked,incompletePasses};
  const selected=plan.groups.map(g=>rows.find(r=>r.draw===g.draw&&r.revision===g.revision&&r.epoch===g.epoch));
  const ordinaryPlan=selected.filter(r=>r.kind==='ordinary').map(({draw,revision,epoch,cipher})=>({draw,revision,epoch,cipher}));
  const passPlan=selected.filter(r=>r.kind==='pass').map(({ticketId,revision,evidence,cipher})=>({ticketId,revision,evidence,cipher}));
  return {state:'prepared',owner,ordinaryPlan,passPlan,plan,blocked,incompletePasses};
 }
 async function transmit(prepared,job){
  const {owner,ordinaryPlan,passPlan,plan,blocked,incompletePasses}=prepared;
  let used=false,permitted=false,response;
  const fence=async()=>{if(used)return false;used=true;permitted=await reservations.authorized(job);return permitted};
  try{response=await send({owner,endpointCipher:job.endpointCipher,ticketIds:plan.ticketIds},fence)}catch{response={outcome:'unknown'}}
  let outcome='unknown';
  if(used&&!permitted&&response?.outcome==='not_authorized')outcome='unsent';
  else if(used&&permitted&&response?.outcome==='accepted')outcome='accepted';
  else if(used&&permitted&&response?.outcome==='transient'&&response.status===429)outcome='retry429';
  return {job,outcome,retryAfter:response?.retryAfterSeconds??0,details:{blocked,incompletePasses,ordinary:ordinaryPlan.length,passes:passPlan.length,tickets:plan.ticketIds.length}};
 }
 async function process(owner){
  const p=await prepare(owner);
  if(p.state!=='prepared')return p;
  const job=await reservations.reserve(owner,p.ordinaryPlan,p.passPlan,randomToken());
  if(!job)return {state:'stale',blocked:p.blocked,incompletePasses:p.incompletePasses};
  const r=await transmit(p,job);
  return {state:await reservations.settle(job,r.outcome,r.retryAfter),...r.details};
 }
 // Batch only the mutations, never the final authorization fence.
 // Each actual transport still calls authorized immediately before sending.
 // Do not retry an uncertain batch; recovery closes outstanding leases.
 // Optional laboratory instrumentation. Measures elapsed wall time of
 // non-overlapping wave phases, never CPU; no extra SQL or network.
 function measured(name,fn){
  if(!observePhase)return fn();
  const start=Date.now();
  return (async()=>{try{return await fn()}finally{
   observePhase(name,Math.max(0,Date.now()-start));
  }})();
 }
 async function processWave(owners){
  if(!Array.isArray(owners)||owners.length<1||owners.length>6||new Set(owners).size!==owners.length)throw Error('wave');
  if(typeof reservations.reserveWave!=='function'||typeof reservations.settleWave!=='function')throw Error('batch reservations missing');
  const discovery=batchDiscovery?await measured('discovery',()=>discoverWave(owners)):null;
  const prepared=await measured('prepare',()=>Promise.allSettled(owners.map((owner,i)=>prepare(owner,discovery?.[i]??null)))),results=new Array(owners.length),work=[];
  prepared.forEach((r,i)=>{
   if(r.status==='rejected')results[i]={state:'unconfirmed'};
   else if(r.value.state!=='prepared')results[i]=r.value;
   else work.push({i,p:r.value,lease:randomToken()});
  });
  if(!work.length)return results;
  const jobs=await measured('reserve',()=>reservations.reserveWave(work.map(({p,lease})=>({owner:p.owner,ordinary:p.ordinaryPlan,passes:p.passPlan,lease}))));
  if(!Array.isArray(jobs)||jobs.length!==work.length)throw Error('reserve wave response');
  const sends=await measured('authorizeTransport',()=>Promise.allSettled(work.map(async ({p},i)=>jobs[i]?transmit(p,jobs[i]):null)));
  const finished=[];
  sends.forEach((r,i)=>{
   const {p,i:index}=work[i];
   if(r.status==='rejected')results[index]={state:'unconfirmed'};
   else if(r.value===null)results[index]={state:'stale',blocked:p.blocked,incompletePasses:p.incompletePasses};
   else finished.push({index,...r.value});
  });
  if(finished.length){
   const states=await measured('settle',()=>reservations.settleWave(finished));
   if(!Array.isArray(states)||states.length!==finished.length)throw Error('settle wave response');
   finished.forEach((r,i)=>{results[r.index]={state:states[i],...r.details}});
  }
  return results;
 }
 return Object.freeze({process,processWave});
}
export {createMixedDispatch};
