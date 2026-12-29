// LAB ONLY. Common public draw signal for both receipt families.
// Never run with independent consumers. Recovery closes the entire mixed job.
import {boundedNextSql,boundedPageSql} from './compact-pass-cohort.mjs';
import {partitionOf,partitionFilter} from './compact-queue-partitions.mjs';
const schema="CREATE INDEX lab_mixed_expiry ON lab_mixed_jobs(lease_until,owner);";
// Opt-in index; measure its extra writes before choosing production layout.
const hybridRecoverySchema="CREATE INDEX lab_ordinary_global_expiry ON lab_owner_draw(lease_until,owner,lease) WHERE state='dispatching';";
const directBusy=" AND NOT EXISTS(SELECT 1 FROM lab_owner_draw x INDEXED BY lab_group_owner WHERE x.owner=p.owner AND x.state='dispatching')";
const baselinePass="SELECT p.owner,max(p.available_at,120+(SELECT max(g.published_at) FROM json_each(p.dependencies) d JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':') JOIN lab_group_publications g ON g.draw_key=e.draw_key AND g.epoch=e.epoch)) AS due FROM lab_pass_routes r JOIN lab_pass p ON p.owner=r.owner AND p.ticket_id=r.ticket_id JOIN lab_installations i ON i.id=p.owner WHERE r.draw_key=? AND i.enabled=1 AND i.expires_at>? AND p.state='pending' AND p.attempts<4 AND NOT EXISTS(SELECT 1 FROM lab_mixed_jobs j WHERE j.owner=p.owner) AND NOT EXISTS(SELECT 1 FROM json_each(p.dependencies) d LEFT JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':') LEFT JOIN lab_group_publications g ON g.draw_key=e.draw_key AND g.epoch=e.epoch WHERE e.epoch IS NULL OR e.ready<>1 OR g.published_at IS NULL)";
function createMixedQueue({db,reservations,dispatch,sendWake,nowSeconds,enabled=false,maxOwners=8,cohortDiscovery=false,parallelOwners=1,batchMutations=false,hybridRecovery=false,batchQueueReads=false,partition=null,quota=null}){
 // Experimental ceilings only; defaults unchanged. Six is the platform's
 // outgoing-connection ceiling, not a recommended live configuration.
 if(!Number.isInteger(maxOwners)||maxOwners<1||maxOwners>18)throw Error('limit');
 if(!Number.isInteger(parallelOwners)||parallelOwners<1||parallelOwners>6||parallelOwners>maxOwners)throw Error('parallel limit');
 if(batchMutations&&typeof dispatch.processWave!=='function')throw Error('batch dispatch missing');
 if(hybridRecovery&&!cohortDiscovery)throw Error('hybrid requires cohort discovery');
 if(batchQueueReads&&(!cohortDiscovery||!hybridRecovery||typeof db.batch!=='function'))throw Error('queue read batch requires hybrid');
 if(quota!==null&&(typeof quota.reserve!=='function'||!quota.startCost||!quota.consumeCost))throw Error('quota configuration');
 // Optional experimental admission, before discovery or mutations. Costs
 // must include ledger, recovery, continuation and other per-cycle overhead.
 // Denial/uncertainty leaves pending work for an external bounded resumer.
 async function admit(kind){
  if(quota===null)return null;
  try{const r=await quota.reserve(kind==='start'?quota.startCost:quota.consumeCost);return r?.state==='reserved'?null:r?.state==='deferred'?'quota_deferred':'quota_unknown'}catch{return 'quota_unknown'}
 }
 const scoped=partition!==null;
 if(scoped&&(!hybridRecovery||!cohortDiscovery||!batchQueueReads||!batchMutations))throw Error('partition requires hybrid batches');
 const ownerFilter=scoped?partitionFilter(partition,'p.owner'):'';
 const leaseFilter=scoped?partitionFilter(partition,'owner'):'';
 const expiryIndex=scoped?'lab_partition_mixed_expiry':'lab_mixed_expiry';
 const q=(s,...a)=>db.prepare(s).bind(...a);
 const type=scoped?'compact-mixed-wake-lab-v2-p'+partition:'compact-mixed-wake-lab-v1',validDraw=x=>typeof x==='string'&&/^[A-Z]{4}:\d{4}-\d{2}-\d{2}$/.test(x);
 const now=()=>{const t=nowSeconds();if(!Number.isSafeInteger(t)||t<=0)throw Error('clock');return t};
 async function all(s,...a){const r=await q(s,...a).all();if(!r.success||!Array.isArray(r.results))throw Error('query');return r.results}
 // Batch independent read-only discoveries, not mutations or fences.
 async function readBatch(statements){
  const results=await db.batch(statements);
  if(!Array.isArray(results)||results.length!==statements.length||results.some(r=>r?.success!==true||!Array.isArray(r.results)))throw Error('queue read batch');
  return results.map(r=>r.results);
 }
 const ordinary="SELECT p.owner,max(p.available_at,g.published_at+120) AS due FROM lab_owner_draw p INDEXED BY lab_due_work JOIN lab_draw_epoch e USING(draw_key) JOIN lab_group_publications g ON g.draw_key=e.draw_key AND g.epoch=e.epoch JOIN lab_installations i ON i.id=p.owner WHERE p.draw_key=? AND i.enabled=1 AND i.expires_at>? AND p.state IN('pending','prepared') AND p.state='pending' AND p.attempts<4 AND e.ready=1 AND (p.blocked_epoch IS NULL OR p.blocked_epoch<>e.epoch) AND NOT EXISTS(SELECT 1 FROM lab_mixed_jobs j WHERE j.owner=p.owner)";
 const pass=baselinePass;
 const ordinaryEligible=(scoped?ordinary.replace('lab_due_work','lab_partition_due'):ordinary)+(hybridRecovery?directBusy:'')+ownerFilter;
 const passEligible=sql=>hybridRecovery?(scoped?sql.replace('lab_pass_cohort_pending','lab_partition_pass'):sql).replace("AND NOT EXISTS(SELECT 1 FROM lab_mixed_jobs j WHERE j.owner=p.owner)","AND NOT EXISTS(SELECT 1 FROM lab_mixed_jobs j WHERE j.owner=p.owner)"+directBusy+ownerFilter):sql;
 const directExpiry="SELECT p.owner,p.lease,p.lease_until FROM lab_owner_draw p INDEXED BY "+(scoped?'lab_partition_direct_expiry':'lab_ordinary_global_expiry')+" WHERE p.state='dispatching' AND NOT EXISTS(SELECT 1 FROM lab_mixed_jobs j WHERE j.owner=p.owner)"+ownerFilter;

 // The ordinary draw has a single publication timestamp, so ordering
 // by available_at yields the earliest due record via the partial index.
 // Limit each family before merging: never sort the entire ordinary draw.
 const ordinaryFirst=ordinaryEligible+" ORDER BY p.available_at,p.owner LIMIT 1";
 const ordinaryPage=ordinaryEligible+" AND p.available_at<=? AND g.published_at<=?-120 ORDER BY p.available_at,p.owner LIMIT ?";
 const passPage="SELECT owner,min(due) AS due FROM ("+pass+") WHERE due<=? GROUP BY owner ORDER BY min(due),owner LIMIT ?";
 async function candidates(draw,t,limit){
  if(cohortDiscovery){
   const [ordinaryRows,passRows]=batchQueueReads
    ?await readBatch([q(ordinaryPage,draw,t,t,t,limit),q(passEligible(boundedPageSql),draw,t,t,t,limit)])
    :[await all(ordinaryPage,draw,t,t,t,limit),await all(passEligible(boundedPageSql),draw,t,t,t,limit)];
   const owners=new Map();
   for(const row of [...ordinaryRows,...passRows])owners.set(row.owner,Math.min(owners.get(row.owner)??Infinity,row.due));
   return [...owners].map(([owner,due])=>({owner,due})).sort((a,b)=>a.due-b.due||(a.owner<b.owner?-1:a.owner>b.owner?1:0)).slice(0,limit);
  }
  return all("SELECT owner,min(due) AS due FROM (SELECT * FROM ("+ordinaryPage+") UNION ALL SELECT * FROM ("+passPage+")) GROUP BY owner ORDER BY min(due),owner LIMIT ?",draw,t,t,t,limit,draw,t,t,limit,limit);
 }
 async function nextAt(draw,t){
  if(cohortDiscovery){
   const ordinaryDueSql="SELECT min(due) AS due FROM (SELECT (SELECT due FROM ("+ordinaryFirst+")) AS due UNION ALL SELECT (SELECT lease_until FROM lab_mixed_jobs INDEXED BY "+expiryIndex+" WHERE 1=1"+leaseFilter+" ORDER BY lease_until,owner LIMIT 1))";
   const directDueSql=directExpiry+" ORDER BY p.lease_until,p.owner,p.lease LIMIT 1";
   let ordinaryDue,passDue,directDue;
   if(batchQueueReads){
    const rows=await readBatch([q(ordinaryDueSql,draw,t),q(passEligible(boundedNextSql),draw,t),q(directDueSql)]);
    [ordinaryDue,passDue,directDue]=rows.map(r=>r[0]??null);
   }else{
    ordinaryDue=await q(ordinaryDueSql,draw,t).first();
    passDue=await q(passEligible(boundedNextSql),draw,t).first();
   }
   if(!ordinaryDue||!passDue||[ordinaryDue.due,passDue.due].some(x=>x!==null&&!Number.isSafeInteger(x)))throw Error('due');
   const values=[ordinaryDue.due,passDue.due].filter(x=>x!==null);
   if(hybridRecovery){
    const row=batchQueueReads?directDue:await q(directDueSql).first();
    if(row){if(!Number.isSafeInteger(row.lease_until))throw Error('ordinary due');values.push(row.lease_until);}
   }
   return values.length?Math.min(...values):null;
  }
  const r=await q("SELECT min(due) AS due FROM (SELECT (SELECT due FROM ("+ordinaryFirst+")) AS due UNION ALL SELECT min(due) AS due FROM ("+pass+") UNION ALL SELECT (SELECT lease_until FROM lab_mixed_jobs INDEXED BY lab_mixed_expiry ORDER BY lease_until,owner LIMIT 1))",draw,t,draw,t).first();
  if(!r||r.due!==null&&!Number.isSafeInteger(r.due))throw Error('due');
  return r.due;
 }
 async function schedule(draw,createdAt,due){
  if(due===null)return 'idle';
  const t=now(),delay=Math.max(0,due-t);
  if(delay>600||t+delay-createdAt>1800)return 'fallback';
  await sendWake({type,draw,createdAt},{delaySeconds:delay});
  return delay?'deferred':'continued';
 }
 async function start(draw){
  if(!enabled)return 'disabled';
  if(!validDraw(draw))throw Error('draw');
  const denied=await admit('start');if(denied)return denied;
  try{const t=now();return await schedule(draw,t,await nextAt(draw,t))}catch{return 'fallback'}
 }
 async function consume(m){
  const t=now();
  if(!enabled||!m||Object.keys(m).sort().join(',')!=='createdAt,draw,type'||m.type!==type||!validDraw(m.draw)||!Number.isSafeInteger(m.createdAt)||m.createdAt>t||t-m.createdAt>1800)return {state:'ignored',attempted:0,sent:0};
  const denied=await admit('consume');if(denied)return {state:denied,attempted:0,sent:0};
  let attempted=0,sent=0,progress=0,exception=false;
  try{
   const expired=await all("SELECT owner,lease FROM lab_mixed_jobs INDEXED BY "+expiryIndex+" WHERE lease_until<=?"+leaseFilter+" ORDER BY lease_until,owner LIMIT ?",t,maxOwners);
   if(scoped&&expired.some(r=>partitionOf(r.owner)!==partition))throw Error('partition recovery');
   for(const job of expired){
    if(now()-t>=15)break;
    attempted++;
    if(await reservations.settle(hybridRecovery?{...job,kind:'mixed'}:job,'expired')==='stopped')progress++;else exception=true;
   }
   if(hybridRecovery&&attempted<maxOwners&&now()-t<15){
    // Index-bounded page of rows, not a global GROUP BY. Several rows
    // can share a lease; a short page is safe and the next wake continues.
    const rows=await all(directExpiry+" AND p.lease_until<=? ORDER BY p.lease_until,p.owner,p.lease LIMIT ?",now(),maxOwners-attempted);
    if(scoped&&rows.some(r=>partitionOf(r.owner)!==partition))throw Error('partition direct recovery');
    const unique=new Map(rows.map(row=>[row.owner+':'+row.lease,row]));
    for(const job of unique.values()){
     if(now()-t>=15)break;
     attempted++;
     if(await reservations.settle({...job,kind:'ordinary'},'expired')==='stopped')progress++;else exception=true;
    }
   }
   if(attempted<maxOwners&&now()-t<15){
    const rows=await candidates(m.draw,now(),maxOwners-attempted);
    if(scoped&&rows.some(r=>partitionOf(r.owner)!==partition))throw Error('partition candidate');
    // Each wave consists of distinct owners; durable reservations remain
    // authoritative even if another consumer sees the same candidate.
    // Wait for ALL started work before scheduling any continuation.
    for(let offset=0;offset<rows.length;offset+=parallelOwners){
     if(now()-t>=15)break;
     const wave=rows.slice(offset,offset+parallelOwners);
     attempted+=wave.length;
     const results=batchMutations
      ?(await dispatch.processWave(wave.map(row=>row.owner))).map(value=>({status:'fulfilled',value}))
      :await Promise.allSettled(wave.map(async row=>dispatch.process(row.owner)));
     for(const item of results){
      if(item.status==='rejected'){exception=true;continue}
      const result=item.value;
      if(result.state==='sent')sent++;
      progress+=result.blocked??0;
      if(['sent','retry','stopped','not_authorized'].includes(result.state))progress++;
      if(['unsupported','unsupported_overlap','unsupported_size','unconfirmed'].includes(result.state)||result.incompletePasses>0)exception=true;
     }
     if(exception)break;
    }
   }
   const next=await nextAt(m.draw,now());
   if(next===null)return {state:'drained',attempted,sent};
   if((exception||!progress)&&next<=now())return {state:'fallback',attempted,sent};
   return {state:await schedule(m.draw,m.createdAt,next),attempted,sent};
  }catch{return {state:'fallback',attempted,sent}}
 }
 return Object.freeze({start,consume});
}
export {schema,hybridRecoverySchema,createMixedQueue,baselinePass};
