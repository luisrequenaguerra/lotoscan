// LAB ONLY. Reuse real credential verification. All installation rows are
// synthetic, provisioned by a test fixture (no enrollment HTTP route).
import {requiredCoverage} from '../server/ticket-coverage.mjs';
const schema=`
CREATE TABLE lab_installations(
 id TEXT PRIMARY KEY, credential_hash TEXT NOT NULL, endpoint_cipher TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation>0),
 expires_at INTEGER NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN(0,1))
) WITHOUT ROWID;
CREATE INDEX lab_installation_expiry ON lab_installations(expires_at,id);
CREATE INDEX lab_group_owner ON lab_owner_draw(owner,draw_key);
`;
const ownerOk=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const positive=x=>Number.isSafeInteger(x)&&x>0;
const drawOk=x=>typeof x==='string'&&/^[A-Z]{4}:\d{4}-\d{2}-\d{2}$/.test(x);
function createConsentLab({db,auth,snapshot,nowSeconds}){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const now=()=>{const t=nowSeconds();if(!positive(t))throw Error('clock');return t};
 async function one(sql,...args){
  const r=await q(sql,...args).all();if(r.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('consent write');return r.results[0]??null;
 }
 async function current(owner,token){
  if(!ownerOk(owner))return null;
  const row=await q('SELECT * FROM lab_installations WHERE id=? AND enabled=1',owner).first();
  return await auth.verify(row,owner,token,now())?row:null;
 }
 async function register({owner,token,draw,revision,members}){
  if(!drawOk(draw)||!positive(revision))throw Error('identity');
  const row=await current(owner,token);if(!row)return 'unauthorized';
  const through=requiredCoverage([draw.slice(5)],now());
  if(!through||row.expires_at<through)return 'coverage_insufficient';
  const sealed=await snapshot.seal(owner,draw,revision,members);
  const t=now(),coverage=requiredCoverage([draw.slice(5)],t);
  if(!coverage)return 'coverage_insufficient';
  // Credential, consent, endpoint generation and expiry rechecked atomically
  // after asynchronous validation and encryption. No stale write on revocation.
  const result=await one("INSERT INTO lab_owner_draw(draw_key,owner,revision,cipher,state) SELECT ?,id,?,?,'pending' FROM lab_installations WHERE id=? AND enabled=1 AND credential_hash=? AND generation=? AND expires_at=? AND expires_at>=? AND expires_at>? ON CONFLICT(draw_key,owner) DO UPDATE SET revision=excluded.revision,cipher=excluded.cipher,epoch=NULL,state='pending',attempts=0,available_at=0,blocked_epoch=NULL WHERE excluded.revision>lab_owner_draw.revision AND lab_owner_draw.state IN('pending','prepared') RETURNING revision",draw,revision,sealed,owner,row.credential_hash,row.generation,row.expires_at,coverage,t);
  return result?'registered':'conflict';
 }
 async function reserveChecked(draw,owner,revision,epoch,cipher,lease,t){
  if(!drawOk(draw)||!ownerOk(owner)||!positive(revision)||!positive(epoch)||typeof cipher!=='string'||!ownerOk(lease)||!positive(t))throw Error('reserve identity');
  // Return the same endpoint generation and encrypted subscription selected
  // inside the reservation. Subsequent renewal must invalidate this send.
  return await one("UPDATE lab_owner_draw SET state='dispatching',epoch=?,lease=?,lease_until=?,attempts=attempts+1 WHERE draw_key=? AND owner=? AND revision=? AND cipher=? AND available_at<=? AND attempts<4 AND (blocked_epoch IS NULL OR blocked_epoch<>?) AND (state='pending' OR state='prepared' AND epoch<>?) AND EXISTS(SELECT 1 FROM lab_draw_epoch e WHERE e.draw_key=lab_owner_draw.draw_key AND e.epoch=? AND e.ready=1) AND EXISTS(SELECT 1 FROM lab_installations i WHERE i.id=lab_owner_draw.owner AND i.enabled=1 AND i.expires_at>?) RETURNING owner,revision,epoch,cipher,attempts,(SELECT generation FROM lab_installations WHERE id=lab_owner_draw.owner) AS generation,(SELECT endpoint_cipher FROM lab_installations WHERE id=lab_owner_draw.owner) AS endpointCipher",epoch,lease,t+120,draw,owner,revision,cipher,t,epoch,epoch,epoch,t);
 }
 async function authorized(draw,owner,revision,epoch,lease,t,reserved){
  if(!drawOk(draw)||!ownerOk(owner)||!positive(revision)||!positive(epoch)||!ownerOk(lease)||!positive(t)||!positive(reserved?.generation)||typeof reserved.endpointCipher!=='string')return false;
  return !!await q("SELECT 1 AS ok FROM lab_owner_draw p JOIN lab_draw_epoch e USING(draw_key) JOIN lab_installations i ON i.id=p.owner WHERE p.draw_key=? AND p.owner=? AND p.revision=? AND p.epoch=? AND p.lease=? AND p.lease_until>? AND p.state='dispatching' AND e.epoch=p.epoch AND e.ready=1 AND i.enabled=1 AND i.expires_at>? AND i.generation=? AND i.endpoint_cipher=?",draw,owner,revision,epoch,lease,t,t,reserved.generation,reserved.endpointCipher).first();
 }
 // Queue discovery uses the same consent and expiry fences as reservation.
 // Expired installations must not generate an immediate wake loop.
 const eligible="p.state IN('pending','prepared') AND p.attempts<4 AND (p.blocked_epoch IS NULL OR p.blocked_epoch<>e.epoch) AND (p.state='pending' OR p.epoch<>e.epoch)";
 async function queueCandidates(draw,limit,t){
  if(!drawOk(draw)||!Number.isInteger(limit)||limit<1||limit>10||!positive(t))throw Error('queue identity');
  const r=await q("SELECT p.owner,p.revision,p.cipher,e.epoch FROM lab_draw_epoch e JOIN lab_owner_draw p INDEXED BY lab_due_work ON p.draw_key=e.draw_key JOIN lab_installations i ON i.id=p.owner WHERE e.draw_key=? AND e.ready=1 AND i.enabled=1 AND i.expires_at>? AND p.available_at<=? AND "+eligible+" ORDER BY p.available_at,p.owner LIMIT ?",draw,t,t,limit).all();
  if(r.success!==true||!Array.isArray(r.results))throw Error('queue candidates');
  return r.results;
 }
 async function nextAt(draw){
  if(!drawOk(draw))throw Error('draw identity');
  const t=now();
  const r=await q("SELECT min(due) AS due FROM (SELECT (SELECT p.available_at FROM lab_draw_epoch e JOIN lab_owner_draw p INDEXED BY lab_due_work ON p.draw_key=e.draw_key JOIN lab_installations i ON i.id=p.owner WHERE e.draw_key=? AND e.ready=1 AND i.enabled=1 AND i.expires_at>? AND "+eligible+" ORDER BY p.available_at,p.owner LIMIT 1) AS due UNION ALL SELECT (SELECT p.lease_until FROM lab_owner_draw p INDEXED BY lab_expired_work JOIN lab_installations i ON i.id=p.owner WHERE p.draw_key=? AND p.state='dispatching' AND i.enabled=1 AND i.expires_at>? ORDER BY p.lease_until,p.owner LIMIT 1))",draw,t,draw,t).first();
  if(!r||r.due!==null&&(!Number.isSafeInteger(r.due)||r.due<0))throw Error('due time');
  return r.due;
 }
 async function expired(draw,t,limit){
  if(!drawOk(draw)||!positive(t)||!Number.isInteger(limit)||limit<1||limit>10)throw Error('recovery identity');
  const r=await q("SELECT p.owner,p.revision FROM lab_owner_draw p INDEXED BY lab_expired_work JOIN lab_installations i ON i.id=p.owner WHERE p.draw_key=? AND p.state='dispatching' AND p.lease_until<=? AND i.enabled=1 AND i.expires_at>? ORDER BY p.lease_until,p.owner LIMIT ?",draw,t,t,limit).all();
  if(r.success!==true||!Array.isArray(r.results))throw Error('expired query');
  return r.results;
 }
 // Run only from a separately budgeted maintenance cycle, not every wake.
 // At most limit groups and limit installations per call. Recheck expiry
 // inside each DELETE; a renewal committed first preserves the records.
 // This lab assumes installation IDs are never reused after deletion.
 async function cleanupExpired(limit=10){
  if(!Number.isInteger(limit)||limit<1||limit>10)throw Error('cleanup limit');
  const t=now();
  const groups=await q("DELETE FROM lab_owner_draw WHERE (draw_key,owner) IN (SELECT p.draw_key,p.owner FROM lab_installations i INDEXED BY lab_installation_expiry JOIN lab_owner_draw p INDEXED BY lab_group_owner ON p.owner=i.id WHERE i.expires_at<=? ORDER BY i.expires_at,i.id,p.draw_key LIMIT ?) AND EXISTS(SELECT 1 FROM lab_installations i WHERE i.id=lab_owner_draw.owner AND i.expires_at<=?) RETURNING owner,draw_key",t,limit,t).all();
  if(groups.success!==true||!Array.isArray(groups.results)||groups.results.length>limit)throw Error('group cleanup');
  const installs=await q("DELETE FROM lab_installations WHERE id IN (SELECT i.id FROM lab_installations i INDEXED BY lab_installation_expiry WHERE i.expires_at<=? AND NOT EXISTS(SELECT 1 FROM lab_owner_draw p INDEXED BY lab_group_owner WHERE p.owner=i.id) ORDER BY i.expires_at,i.id LIMIT ?) AND expires_at<=? AND NOT EXISTS(SELECT 1 FROM lab_owner_draw p WHERE p.owner=lab_installations.id) RETURNING id",t,limit,t).all();
  if(installs.success!==true||!Array.isArray(installs.results)||installs.results.length>limit)throw Error('installation cleanup');
  return {groups:groups.results.length,installations:installs.results.length};
 }
 // Revocation and ciphertext purge in one atomic statement (trigger below).
 async function revoke(owner,token){
  const row=await current(owner,token);if(!row)return false;
  return !!await one("UPDATE lab_installations SET enabled=0,generation=generation+1,endpoint_cipher='' WHERE id=? AND generation=? AND credential_hash=? AND enabled=1 AND expires_at>? RETURNING id",owner,row.generation,row.credential_hash,now());
 }
 return Object.freeze({register,reserveChecked,authorized,revoke,queueCandidates,nextAt,expired,cleanupExpired});
}
const purgeTrigger=`
CREATE TRIGGER lab_consent_revoked AFTER UPDATE OF enabled ON lab_installations
WHEN NEW.enabled=0 AND OLD.enabled=1
BEGIN
 UPDATE lab_owner_draw SET state='revoked',cipher=NULL,lease=NULL,lease_until=NULL
 WHERE owner=NEW.id AND state IN('pending','prepared','dispatching');
END;
`;
export {schema,purgeTrigger,createConsentLab};
