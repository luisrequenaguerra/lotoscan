// LAB ONLY. Mixed ordinary/pass reservation in a single SQLite statement.
// These rows must not be consumed by either previous independent dispatcher.
// The input plan is trusted server-side evidence, not an external API.
const schema=`
CREATE TABLE lab_mixed_jobs(
 lease TEXT PRIMARY KEY,owner TEXT NOT NULL UNIQUE,
 generation INTEGER NOT NULL,endpoint_cipher TEXT NOT NULL,
 ordinary_count INTEGER NOT NULL,pass_count INTEGER NOT NULL,
 lease_until INTEGER NOT NULL,plan TEXT,
 max_attempts INTEGER NOT NULL DEFAULT 0 CHECK(max_attempts BETWEEN 0 AND 4),
 outcome TEXT CHECK(outcome IN('accepted','unsent','retry429','unknown','expired')),
 retry_at INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE TRIGGER lab_mixed_claim AFTER INSERT ON lab_mixed_jobs
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM lab_owner_draw WHERE owner=NEW.owner AND state='dispatching')
 OR EXISTS(SELECT 1 FROM lab_pass WHERE owner=NEW.owner AND state='dispatching')
 THEN RAISE(ABORT,'mixed stale') END;
 UPDATE lab_owner_draw SET state='dispatching',
 epoch=(SELECT json_extract(j.value,'$.epoch') FROM json_each(NEW.plan,'$.ordinary') j WHERE json_extract(j.value,'$.draw')=lab_owner_draw.draw_key),
 lease=NEW.lease,lease_until=NEW.lease_until,attempts=attempts+1
 WHERE owner=NEW.owner AND state='pending' AND attempts<4 AND available_at<=NEW.lease_until-120
 AND EXISTS(SELECT 1 FROM json_each(NEW.plan,'$.ordinary') j JOIN lab_draw_epoch e ON e.draw_key=lab_owner_draw.draw_key
 WHERE json_extract(j.value,'$.draw')=lab_owner_draw.draw_key
 AND json_extract(j.value,'$.revision')=lab_owner_draw.revision AND json_extract(j.value,'$.cipher')=lab_owner_draw.cipher
 AND json_extract(j.value,'$.epoch')=e.epoch AND e.ready=1 AND (blocked_epoch IS NULL OR blocked_epoch<>e.epoch));
 SELECT CASE WHEN changes()<>NEW.ordinary_count THEN RAISE(ABORT,'mixed stale') END;
 UPDATE lab_pass SET state='dispatching',lease=NEW.lease,lease_until=NEW.lease_until,attempts=attempts+1,
 evidence=(SELECT json_extract(j.value,'$.evidence') FROM json_each(NEW.plan,'$.passes') j WHERE json_extract(j.value,'$.ticketId')=lab_pass.ticket_id)
 WHERE owner=NEW.owner AND state='pending' AND attempts<4 AND available_at<=NEW.lease_until-120
 AND EXISTS(SELECT 1 FROM json_each(NEW.plan,'$.passes') j WHERE json_extract(j.value,'$.ticketId')=lab_pass.ticket_id
 AND json_extract(j.value,'$.revision')=lab_pass.revision AND json_extract(j.value,'$.cipher')=lab_pass.cipher
 AND json_array_length(lab_pass.dependencies)=json_array_length(j.value,'$.evidence')
 AND NOT EXISTS(SELECT 1 FROM json_each(lab_pass.dependencies) d WHERE NOT EXISTS(
 SELECT 1 FROM json_each(j.value,'$.evidence') v JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':')
 WHERE json_extract(v.value,'$.key')=d.value AND json_extract(v.value,'$.epoch')=e.epoch AND e.ready=1)));
 SELECT CASE WHEN changes()<>NEW.pass_count THEN RAISE(ABORT,'mixed stale') END;
 UPDATE lab_mixed_jobs SET plan=NULL,max_attempts=max(coalesce((SELECT max(attempts) FROM lab_owner_draw WHERE owner=NEW.owner AND lease=NEW.lease),0),coalesce((SELECT max(attempts) FROM lab_pass WHERE owner=NEW.owner AND lease=NEW.lease),0)) WHERE lease=NEW.lease;
END;
-- Settlement is atomic across both stores. A missing member rolls back all
-- mutations. Never retry a request with an ambiguous provider outcome.
CREATE TRIGGER lab_mixed_finish AFTER UPDATE OF outcome ON lab_mixed_jobs
WHEN NEW.outcome IS NOT NULL AND OLD.outcome IS NULL
BEGIN
 UPDATE lab_owner_draw SET
 state=CASE WHEN NEW.outcome='accepted' THEN 'sent' WHEN NEW.outcome IN('unsent','retry429') THEN 'pending' ELSE 'stopped' END,
 cipher=CASE WHEN NEW.outcome IN('unsent','retry429') THEN cipher ELSE NULL END,
 epoch=CASE WHEN NEW.outcome IN('unsent','retry429') THEN NULL ELSE epoch END,
 lease=NULL,lease_until=NULL,available_at=NEW.retry_at,
 attempts=max(0,attempts-(NEW.outcome='unsent'))
 WHERE owner=NEW.owner AND lease=NEW.lease AND state='dispatching';
 SELECT CASE WHEN changes()<>NEW.ordinary_count THEN RAISE(ABORT,'mixed settlement stale') END;
 UPDATE lab_pass SET
 state=CASE WHEN NEW.outcome='accepted' THEN 'sent' WHEN NEW.outcome IN('unsent','retry429') THEN 'pending' ELSE 'stopped' END,
 cipher=CASE WHEN NEW.outcome IN('unsent','retry429') THEN cipher ELSE NULL END,
 evidence=NULL,lease=NULL,lease_until=NULL,available_at=NEW.retry_at,
 attempts=max(0,attempts-(NEW.outcome='unsent'))
 WHERE owner=NEW.owner AND lease=NEW.lease AND state='dispatching';
 SELECT CASE WHEN changes()<>NEW.pass_count THEN RAISE(ABORT,'mixed settlement stale') END;
 DELETE FROM lab_mixed_jobs WHERE lease=NEW.lease;
END;
CREATE TRIGGER lab_mixed_revoke AFTER UPDATE OF enabled ON lab_installations
WHEN NEW.enabled=0 AND OLD.enabled=1 BEGIN
 DELETE FROM lab_mixed_jobs WHERE owner=NEW.id;
END;
`;
function createMixedReserve({db,nowSeconds}){
 const q=(s,...a)=>db.prepare(s).bind(...a);
 const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
 const positive=x=>Number.isSafeInteger(x)&&x>0;
 const now=()=>{const t=nowSeconds();if(!positive(t))throw Error('clock');return t};
 function valid(rows,key){
  return Array.isArray(rows)&&rows.length<=5&&new Set(rows.map(r=>r[key])).size===rows.length&&rows.every(r=>typeof r[key]==='string'&&positive(r.revision)&&typeof r.cipher==='string'&&r.cipher.length>0);
 }
 async function reserve(owner,ordinary,passes,lease){
  if(!id(owner)||!id(lease)||!valid(ordinary,'draw')||!valid(passes,'ticketId')||ordinary.length+passes.length<1||ordinary.length+passes.length>5||!ordinary.every(r=>positive(r.epoch))||!passes.every(r=>Array.isArray(r.evidence)&&r.evidence.length>=2&&r.evidence.length<=31&&new Set(r.evidence.map(v=>v.key)).size===r.evidence.length&&r.evidence.every(v=>typeof v.key==='string'&&positive(v.epoch))))throw Error('invalid plan');
  const t=now();
  try{
   const r=await q("INSERT INTO lab_mixed_jobs(lease,owner,generation,endpoint_cipher,ordinary_count,pass_count,lease_until,plan) SELECT ?,id,generation,endpoint_cipher,?,?,?,? FROM lab_installations WHERE id=? AND enabled=1 AND expires_at>? AND NOT EXISTS(SELECT 1 FROM lab_mixed_jobs WHERE owner=?) RETURNING lease,owner,generation,endpoint_cipher AS endpointCipher,ordinary_count,pass_count,lease_until",lease,ordinary.length,passes.length,t+120,JSON.stringify({ordinary,passes}),owner,t,owner).all();
   if(!r.success||!Array.isArray(r.results)||r.results.length>1)throw Error('mixed reservation failed');
   return r.results[0]??null;
  }catch(e){if(String(e.message).includes('mixed stale'))return null;throw e}
 }
 async function authorized(job){
  const t=now();
  const r=await q("SELECT 1 AS ok FROM lab_mixed_jobs j JOIN lab_installations i ON i.id=j.owner WHERE j.lease=? AND j.owner=? AND j.lease_until>? AND i.enabled=1 AND i.expires_at>? AND i.generation=j.generation AND i.endpoint_cipher=j.endpoint_cipher AND j.generation=? AND j.endpoint_cipher=? AND (SELECT count(*) FROM lab_owner_draw p JOIN lab_draw_epoch e USING(draw_key) WHERE p.owner=j.owner AND p.lease=j.lease AND p.state='dispatching' AND p.lease_until>? AND p.epoch=e.epoch AND e.ready=1)=j.ordinary_count AND (SELECT count(*) FROM lab_pass p WHERE p.owner=j.owner AND p.lease=j.lease AND p.state='dispatching' AND p.lease_until>? AND json_array_length(p.dependencies)=json_array_length(p.evidence) AND NOT EXISTS(SELECT 1 FROM json_each(p.dependencies) d WHERE NOT EXISTS(SELECT 1 FROM json_each(p.evidence) v JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':') WHERE json_extract(v.value,'$.key')=d.value AND json_extract(v.value,'$.epoch')=e.epoch AND e.ready=1)))=j.pass_count",job.lease,job.owner,t,t,job.generation,job.endpointCipher,t,t).first();
  return !!r;
 }
 // A trusted transport may report unsent only when it knows no request
 // was transmitted. Expiry closes a possibly accepted request, never retries.
 async function settle(job,outcome,retryAfter=0){
  if(!id(job?.owner)||!id(job?.lease)||!['accepted','unsent','retry429','unknown','expired'].includes(outcome))throw Error('settlement');
  if(!Number.isSafeInteger(retryAfter)||retryAfter<0||retryAfter>86400){if(outcome==='retry429')outcome='unknown';retryAfter=0}
  const t=now();
  const condition=outcome==='expired'?'lease_until<=?':'lease_until>?';
  try{
   const r=await q("UPDATE lab_mixed_jobs SET outcome=CASE WHEN ?='retry429' AND max_attempts>=4 THEN 'unknown' ELSE ? END,retry_at=CASE WHEN ?='retry429' AND max_attempts<4 THEN ?+max(60*(1 << (max_attempts-1)),?) ELSE 0 END WHERE owner=? AND lease=? AND outcome IS NULL AND "+condition+" RETURNING outcome",outcome,outcome,outcome,t,retryAfter,job.owner,job.lease,t).all();
   if(!r.success||!Array.isArray(r.results)||r.results.length>1)throw Error('settle failed');
   const final=r.results[0]?.outcome;
   return final==='accepted'?'sent':final==='unsent'?'not_authorized':final==='retry429'?'retry':final?'stopped':'unconfirmed';
  }catch(e){if(String(e.message).includes('mixed settlement stale'))return 'unconfirmed';throw e}
 }
 return Object.freeze({reserve,authorized,settle});
}
// Optional lab adapter: use the same validated SQL, not a second version
// of the reservation protocol. Any aborted or uncertain batch is surfaced
// as an error, never converted into a successful per-owner result.
function createMixedBatchReserve({db,nowSeconds}){
 const normal=createMixedReserve({db,nowSeconds});
 async function runWave(items,invoke){
  if(!Array.isArray(items)||items.length<1||items.length>6)throw Error('batch size');
  const pending=[];
  function collect(sql,args,first){
   return new Promise((resolve,reject)=>pending.push({statement:db.prepare(sql).bind(...args),first,resolve,reject}));
  }
  const collector=createMixedReserve({db:{prepare(sql){return {bind:(...args)=>({all:()=>collect(sql,args,false),first:()=>collect(sql,args,true)})}}},nowSeconds});
  const all=Promise.allSettled(items.map(async item=>invoke(collector,item)));
  let failure=null;
  try{
   if(pending.length!==items.length)throw Error('batch statement count');
   const results=await db.batch(pending.map(x=>x.statement));
   if(!Array.isArray(results)||results.length!==pending.length||results.some(x=>x.success!==true||!Array.isArray(x.results)))throw Error('batch response');
   pending.forEach((p,i)=>p.resolve(p.first?results[i].results[0]??null:results[i]));
  }catch(error){
   failure=error;
   pending.forEach(p=>p.reject(error));
  }
  const results=await all;
  if(failure||results.some(x=>x.status!=='fulfilled'))throw Error('mixed batch uncertain or aborted');
  return results.map(x=>x.value);
 }
 async function reserveWave(items){
  if(!Array.isArray(items)||new Set(items.map(x=>x.owner)).size!==items.length)throw Error('duplicate wave owner');
  return runWave(items,(s,x)=>s.reserve(x.owner,x.ordinary,x.passes,x.lease));
 }
 async function settleWave(items){
  if(!Array.isArray(items)||new Set(items.map(x=>x.job.owner)).size!==items.length)throw Error('duplicate wave settlement');
  return runWave(items,(s,x)=>s.settle(x.job,x.outcome,x.retryAfter));
 }
 return Object.freeze({...normal,reserveWave,settleWave});
}
export {schema,createMixedReserve,createMixedBatchReserve};
