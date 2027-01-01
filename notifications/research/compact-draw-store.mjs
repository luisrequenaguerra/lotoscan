// LAB ONLY. This schema is never a production migration.
// One owner/draw row, not five per-ticket chains. A snapshot is treated as an
// opaque, already authenticated ciphertext; no real user data in this lab.
const schema=`
CREATE TABLE lab_draw_epoch(draw_key TEXT PRIMARY KEY,epoch INTEGER NOT NULL,ready INTEGER NOT NULL CHECK(ready IN(0,1))) WITHOUT ROWID;
CREATE TABLE lab_owner_draw(
 draw_key TEXT NOT NULL REFERENCES lab_draw_epoch(draw_key),owner TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),cipher TEXT,epoch INTEGER,
 state TEXT NOT NULL CHECK(state IN('pending','prepared','dispatching','sent','stopped','revoked')),
 lease TEXT,lease_until INTEGER,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 4),
 available_at INTEGER NOT NULL DEFAULT 0 CHECK(available_at>=0),
 blocked_epoch INTEGER,
 PRIMARY KEY(draw_key,owner),
 CHECK((state='dispatching')=(lease IS NOT NULL AND lease_until IS NOT NULL)),
 CHECK((state IN('sent','stopped','revoked'))=(cipher IS NULL))
) WITHOUT ROWID;
-- Partial indexes are a LAB trade-off: extra index writes, fewer scans.
-- Keep terminal receipts out of the active-work index.
CREATE INDEX lab_due_work ON lab_owner_draw(draw_key,available_at,owner) WHERE state IN('pending','prepared') AND attempts<4;
CREATE INDEX lab_expired_work ON lab_owner_draw(draw_key,lease_until,owner) WHERE state='dispatching';
`;
const ownerOk=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const drawOk=x=>typeof x==='string'&&/^[A-Z]{4}:\d{4}-\d{2}-\d{2}$/.test(x);
const positive=x=>Number.isSafeInteger(x)&&x>0;
function createCompactDrawStore(db){
 const q=(s,...a)=>db.prepare(s).bind(...a);
 async function one(s,...a){const r=await q(s,...a).all();if(r.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('lab write');return r.results[0]??null}
 function identity(draw,owner,revision){if(!drawOk(draw)||!ownerOk(owner)||!positive(revision))throw Error('invalid identity')}
 // In the lab a correction changes a shared epoch, rather than rewriting the
 // whole population of prepared rows. Final dispatch always checks the epoch.
 async function publish(draw,epoch,ready){
  if(!drawOk(draw)||!positive(epoch)||typeof ready!=='boolean')throw Error('invalid epoch');
  return !!await one("INSERT INTO lab_draw_epoch VALUES(?,?,?) ON CONFLICT(draw_key) DO UPDATE SET epoch=excluded.epoch,ready=excluded.ready WHERE excluded.epoch>lab_draw_epoch.epoch OR (excluded.epoch=lab_draw_epoch.epoch AND lab_draw_epoch.ready=0 AND excluded.ready=1) RETURNING epoch",draw,epoch,+ready);
 }
 async function register(draw,owner,revision,cipher){
  identity(draw,owner,revision);
  if(typeof cipher!=='string'||!cipher||cipher.length>65536)throw Error('invalid snapshot');
  return !!await one("INSERT INTO lab_owner_draw(draw_key,owner,revision,cipher,state) VALUES(?,?,?,?,'pending') ON CONFLICT(draw_key,owner) DO UPDATE SET revision=excluded.revision,cipher=excluded.cipher,epoch=NULL,state='pending',attempts=0,available_at=0,blocked_epoch=NULL WHERE excluded.revision>lab_owner_draw.revision AND lab_owner_draw.state IN('pending','prepared') RETURNING revision",draw,owner,revision,cipher);
 }
 async function candidates(draw,after='',limit=50,now=0){
  if(!drawOk(draw)||after!==''&&!ownerOk(after)||!Number.isInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(now)||now<0)throw Error('invalid page');
  const r=await q("SELECT p.owner,p.revision,p.cipher,e.epoch FROM lab_owner_draw p JOIN lab_draw_epoch e USING(draw_key) WHERE p.draw_key=? AND p.owner>? AND e.ready=1 AND p.available_at<=? AND p.attempts<4 AND (p.blocked_epoch IS NULL OR p.blocked_epoch<>e.epoch) AND (p.state='pending' OR p.state='prepared' AND p.epoch<>e.epoch) ORDER BY p.owner LIMIT ?",draw,after,now,limit).all();
  if(r.success!==true)throw Error('lab read');return r.results;
 }
 // Exceptional incomplete groups are not polled continuously. A new
 // result epoch or a new receipt revision makes them eligible again.
 async function blockIncomplete(draw,row){
  identity(draw,row.owner,row.revision);
  if(!positive(row.epoch)||typeof row.cipher!=='string')throw Error('invalid incomplete group');
  return !!await one("UPDATE lab_owner_draw SET blocked_epoch=? WHERE draw_key=? AND owner=? AND revision=? AND cipher=? AND (state='pending' OR state='prepared' AND epoch<>?) AND (blocked_epoch IS NULL OR blocked_epoch<>?) AND EXISTS(SELECT 1 FROM lab_draw_epoch e WHERE e.draw_key=lab_owner_draw.draw_key AND e.epoch=? AND e.ready=1) RETURNING owner",row.epoch,draw,row.owner,row.revision,row.cipher,row.epoch,row.epoch,row.epoch);
 }
 // Separate ordered due-work query: avoid rescanning already delivered
 // owners at the start of every wake. The legacy keyset query remains for
 // comparisons. Forced indexes are limited to this laboratory schema.
 async function queueCandidates(draw,limit,now){
  if(!drawOk(draw)||!Number.isInteger(limit)||limit<1||limit>10||!positive(now))throw Error('invalid queue page');
  const r=await q("SELECT p.owner,p.revision,p.cipher,e.epoch FROM lab_draw_epoch e JOIN lab_owner_draw p INDEXED BY lab_due_work ON p.draw_key=e.draw_key WHERE e.draw_key=? AND e.ready=1 AND p.state IN('pending','prepared') AND p.attempts<4 AND p.available_at<=? AND (p.blocked_epoch IS NULL OR p.blocked_epoch<>e.epoch) AND (p.state='pending' OR p.epoch<>e.epoch) ORDER BY p.available_at,p.owner LIMIT ?",draw,now,limit).all();
  if(r.success!==true)throw Error('queue candidate query failed');
  return r.results;
 }
 async function nextAt(draw){
  if(!drawOk(draw))throw Error('invalid draw');
  const r=await q("SELECT min(due) AS due FROM (SELECT (SELECT p.available_at FROM lab_draw_epoch e JOIN lab_owner_draw p INDEXED BY lab_due_work ON p.draw_key=e.draw_key WHERE e.draw_key=? AND e.ready=1 AND p.state IN('pending','prepared') AND p.attempts<4 AND (p.blocked_epoch IS NULL OR p.blocked_epoch<>e.epoch) AND (p.state='pending' OR p.epoch<>e.epoch) ORDER BY p.available_at,p.owner LIMIT 1) AS due UNION ALL SELECT (SELECT lease_until FROM lab_owner_draw INDEXED BY lab_expired_work WHERE draw_key=? AND state='dispatching' ORDER BY lease_until,owner LIMIT 1))",draw,draw).first();
  if(!r||r.due!==null&&(!Number.isSafeInteger(r.due)||r.due<0))throw Error('invalid due time');
  return r.due;
 }
 async function expired(draw,now,limit){
  if(!drawOk(draw)||!positive(now)||!Number.isInteger(limit)||limit<1||limit>10)throw Error('invalid recovery');
  const r=await q("SELECT owner,revision FROM lab_owner_draw INDEXED BY lab_expired_work WHERE draw_key=? AND state='dispatching' AND lease_until<=? ORDER BY lease_until,owner LIMIT ?",draw,now,limit).all();
  if(r.success!==true)throw Error('expired query failed');
  return r.results;
 }
 async function prepare(draw,owner,revision,epoch,cipher){
  identity(draw,owner,revision);
  if(!positive(epoch)||typeof cipher!=='string')throw Error('invalid preparation');
  return !!await one("UPDATE lab_owner_draw SET state='prepared',epoch=? WHERE draw_key=? AND owner=? AND revision=? AND cipher=? AND (state='pending' OR state='prepared' AND epoch<>?) AND EXISTS(SELECT 1 FROM lab_draw_epoch e WHERE e.draw_key=lab_owner_draw.draw_key AND e.epoch=? AND e.ready=1) RETURNING owner",epoch,draw,owner,revision,cipher,epoch,epoch);
 }
 async function reserve(draw,owner,revision,epoch,lease,now){
  identity(draw,owner,revision);
  if(!positive(epoch)||!ownerOk(lease)||!positive(now))throw Error('invalid lease');
  return await one("UPDATE lab_owner_draw SET state='dispatching',lease=?,lease_until=? WHERE draw_key=? AND owner=? AND revision=? AND state='prepared' AND epoch=? AND EXISTS(SELECT 1 FROM lab_draw_epoch e WHERE e.draw_key=lab_owner_draw.draw_key AND e.epoch=? AND e.ready=1) RETURNING owner,revision,epoch,cipher",lease,now+120,draw,owner,revision,epoch,epoch);
 }
 // Optional research fast path: reserve the EXACT snapshot just evaluated.
 // Never call from an external API; the trusted checker and decryption precede
 // this CAS. No intermediate prepared write is needed for an eligible group.
 async function reserveChecked(draw,owner,revision,epoch,cipher,lease,now){
  identity(draw,owner,revision);
  if(!positive(epoch)||typeof cipher!=='string'||!cipher||!ownerOk(lease)||!positive(now))throw Error('invalid checked lease');
  return await one("UPDATE lab_owner_draw SET state='dispatching',epoch=?,lease=?,lease_until=?,attempts=attempts+1 WHERE draw_key=? AND owner=? AND revision=? AND cipher=? AND available_at<=? AND attempts<4 AND (blocked_epoch IS NULL OR blocked_epoch<>?) AND (state='pending' OR state='prepared' AND epoch<>?) AND EXISTS(SELECT 1 FROM lab_draw_epoch e WHERE e.draw_key=lab_owner_draw.draw_key AND e.epoch=? AND e.ready=1) RETURNING owner,revision,epoch,cipher,attempts",epoch,lease,now+120,draw,owner,revision,cipher,now,epoch,epoch,epoch);
 }
 // Only for a locally proven pre-transport cancellation, NEVER an ambiguous
 // network result. Reauthorization and revocation fences still apply.
 async function releaseUnsent(draw,owner,revision,lease,now){
  identity(draw,owner,revision);
  if(!ownerOk(lease)||!positive(now))throw Error('invalid unsent release');
  return !!await one("UPDATE lab_owner_draw SET state='pending',epoch=NULL,lease=NULL,lease_until=NULL,attempts=max(0,attempts-1) WHERE draw_key=? AND owner=? AND revision=? AND state='dispatching' AND lease=? AND lease_until>? RETURNING owner",draw,owner,revision,lease,now);
 }
 // Retry ONLY a provider's explicit 429 rejection, with the exact current
 // lease; retain ciphertext, recheck result and authorization next time.
 async function defer429(draw,owner,revision,lease,now,next){
  identity(draw,owner,revision);
  if(!ownerOk(lease)||!positive(now)||!positive(next)||next<=now||next-now>86400)throw Error('invalid retry');
  return !!await one("UPDATE lab_owner_draw SET state='pending',epoch=NULL,lease=NULL,lease_until=NULL,available_at=? WHERE draw_key=? AND owner=? AND revision=? AND lease=? AND lease_until>? AND state='dispatching' AND attempts BETWEEN 1 AND 3 RETURNING owner",next,draw,owner,revision,lease,now);
 }
 async function authorized(draw,owner,revision,epoch,lease,now){
  identity(draw,owner,revision);
  if(!positive(epoch)||!ownerOk(lease)||!positive(now))return false;
  return !!await q("SELECT 1 AS ok FROM lab_owner_draw p JOIN lab_draw_epoch e USING(draw_key) WHERE p.draw_key=? AND p.owner=? AND p.revision=? AND p.epoch=? AND p.lease=? AND p.lease_until>? AND p.state='dispatching' AND e.epoch=p.epoch AND e.ready=1",draw,owner,revision,epoch,lease,now).first();
 }
 async function settle(draw,owner,revision,lease,now,outcome){
  identity(draw,owner,revision);
  if(!ownerOk(lease)||!positive(now)||!['sent','stopped'].includes(outcome))throw Error('invalid settlement');
  return !!await one("UPDATE lab_owner_draw SET state=?,cipher=NULL,lease=NULL,lease_until=NULL WHERE draw_key=? AND owner=? AND revision=? AND lease=? AND lease_until>? AND state='dispatching' RETURNING owner",outcome,draw,owner,revision,lease,now);
 }
 async function expire(draw,owner,revision,now){
  identity(draw,owner,revision);if(!positive(now))throw Error('invalid clock');
  return !!await one("UPDATE lab_owner_draw SET state='stopped',cipher=NULL,lease=NULL,lease_until=NULL WHERE draw_key=? AND owner=? AND revision=? AND state='dispatching' AND lease_until<=? RETURNING owner",draw,owner,revision,now);
 }
 async function revoke(draw,owner,revision){
  identity(draw,owner,revision);
  return !!await one("UPDATE lab_owner_draw SET state='revoked',cipher=NULL,lease=NULL,lease_until=NULL WHERE draw_key=? AND owner=? AND revision=? AND state IN('pending','prepared','dispatching') RETURNING owner",draw,owner,revision);
 }
 return Object.freeze({publish,register,candidates,queueCandidates,blockIncomplete,nextAt,expired,prepare,reserve,reserveChecked,releaseUnsent,defer429,authorized,settle,expire,revoke});
}
export {schema,createCompactDrawStore};
