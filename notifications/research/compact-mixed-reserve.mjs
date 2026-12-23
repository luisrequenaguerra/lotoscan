// LAB ONLY. Mixed ordinary/pass reservation in a single SQLite statement.
// These rows must not be consumed by either previous independent dispatcher.
// The input plan is trusted server-side evidence, not an external API.
const schema=`
CREATE TABLE lab_mixed_jobs(
 lease TEXT PRIMARY KEY,owner TEXT NOT NULL UNIQUE,
 generation INTEGER NOT NULL,endpoint_cipher TEXT NOT NULL,
 ordinary_count INTEGER NOT NULL,pass_count INTEGER NOT NULL,
 lease_until INTEGER NOT NULL,plan TEXT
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
 UPDATE lab_mixed_jobs SET plan=NULL WHERE lease=NEW.lease;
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
 return Object.freeze({reserve,authorized});
}
export {schema,createMixedReserve};
