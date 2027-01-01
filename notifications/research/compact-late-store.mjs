// LAB ONLY. Encrypted differential snapshots, exact ciphertext CAS.
// Not an enrollment API or production migration. Keep the existing policy
// of not enrolling already-final tickets until explicitly decided otherwise.
import {planLateSnapshot,closeLateSnapshot} from './compact-late-plan.mjs';
const schema=`
CREATE TABLE lab_late(
 owner TEXT NOT NULL,draw_key TEXT NOT NULL,revision INTEGER NOT NULL,
 cipher TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN('idle','pending','dispatching')),
 lease TEXT,lease_until INTEGER,epoch INTEGER,
 PRIMARY KEY(owner,draw_key),
 CHECK((state='dispatching')=(lease IS NOT NULL AND lease_until IS NOT NULL AND epoch IS NOT NULL))
) WITHOUT ROWID;
CREATE TRIGGER lab_late_revoke AFTER UPDATE OF enabled ON lab_installations
WHEN NEW.enabled=0 AND OLD.enabled=1 BEGIN
 DELETE FROM lab_late WHERE owner=NEW.id;
END;
`;
function createLateStore({db,cipher,nowSeconds}){
 const q=(s,...a)=>db.prepare(s).bind(...a);
 const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
 const ctx=(owner,draw,revision)=>{
  if(!id(owner)||!/^[A-Z]{4}:\d{4}-\d{2}-\d{2}$/.test(draw)||!Number.isSafeInteger(revision)||revision<1)throw Error('identity');
  return {installationId:owner,ticketId:'late-lab-'+draw.replace(':','-'),revision,purpose:'receipt'};
 };
 const now=()=>{const t=nowSeconds();if(!Number.isSafeInteger(t)||t<1)throw Error('clock');return t};
 async function one(s,...a){const r=await q(s,...a).all();if(!r.success||!Array.isArray(r.results)||r.results.length>1)throw Error('write');return r.results[0]??null}
 async function read(owner,draw){
  return await q("SELECT p.*,i.generation,i.endpoint_cipher AS endpointCipher FROM lab_late p JOIN lab_installations i ON i.id=p.owner WHERE p.owner=? AND p.draw_key=? AND i.enabled=1 AND i.expires_at>?",owner,draw,now()).first();
 }
 async function open(row){return await cipher.open(row.cipher,ctx(row.owner,row.draw_key,row.revision))}
 async function sync(owner,draw,revision,members){
  const context=ctx(owner,draw,revision),old=await read(owner,draw);
  if(old?.state==='dispatching')return 'busy';
  const installation=await q('SELECT generation FROM lab_installations WHERE id=? AND enabled=1 AND expires_at>?',owner,now()).first();
  if(!installation)return 'unauthorized';
  const plan=planLateSnapshot(old?await open(old):null,revision,members);
  if(plan.state!=='ready')return plan.state;
  const sealed=await cipher.seal(plan.ledger,context),state=plan.pending.length?'pending':'idle',t=now();
  const r=await one("INSERT INTO lab_late(owner,draw_key,revision,cipher,state) SELECT id,?,?,?,? FROM lab_installations WHERE id=? AND enabled=1 AND expires_at>? AND generation=? AND (?=0 OR EXISTS(SELECT 1 FROM lab_late WHERE owner=? AND draw_key=? AND revision=? AND cipher=? AND state<>'dispatching')) ON CONFLICT(owner,draw_key) DO UPDATE SET revision=excluded.revision,cipher=excluded.cipher,state=excluded.state WHERE lab_late.revision=? AND lab_late.cipher=? AND lab_late.state<>'dispatching' RETURNING revision",draw,revision,sealed,state,owner,t,installation.generation,old?.revision??0,owner,draw,old?.revision??0,old?.cipher??'',old?.revision??0,old?.cipher??'');
  return r?'registered':'conflict';
 }
 // Trusted checker must have checked ALL pending members for this exact
 // encrypted snapshot and epoch. Never reserve arbitrary member subsets.
 async function reserve(row,epoch,lease){
  if(row?.state!=='pending'||!id(lease)||!Number.isSafeInteger(epoch)||epoch<1)return null;
  const t=now();
  return await one("UPDATE lab_late SET state='dispatching',lease=?,lease_until=?,epoch=? WHERE owner=? AND draw_key=? AND revision=? AND cipher=? AND state='pending' AND EXISTS(SELECT 1 FROM lab_draw_epoch e WHERE e.draw_key=lab_late.draw_key AND e.epoch=? AND e.ready=1) AND EXISTS(SELECT 1 FROM lab_installations i WHERE i.id=lab_late.owner AND i.enabled=1 AND i.expires_at>? AND i.generation=? AND i.endpoint_cipher=?) RETURNING *",lease,t+120,epoch,row.owner,row.draw_key,row.revision,row.cipher,epoch,t,row.generation,row.endpointCipher);
 }
 async function authorized(job,endpoint){
  const t=now();
  return !!await q("SELECT 1 AS ok FROM lab_late p JOIN lab_installations i ON i.id=p.owner JOIN lab_draw_epoch e USING(draw_key) WHERE p.owner=? AND p.draw_key=? AND p.revision=? AND p.cipher=? AND p.lease=? AND p.lease_until>? AND p.state='dispatching' AND e.epoch=p.epoch AND e.ready=1 AND i.enabled=1 AND i.expires_at>? AND i.generation=? AND i.endpoint_cipher=?",job.owner,job.draw_key,job.revision,job.cipher,job.lease,t,t,endpoint.generation,endpoint.endpointCipher).first();
 }
 async function finish(job,outcome){
  if(!['accepted','unknown','unsent','expired'].includes(outcome))throw Error('outcome');
  const ledger=await open(job),pending=ledger.heads.filter(h=>h.state==='pending');
  const updated=closeLateSnapshot(ledger,pending,outcome==='expired'?'unknown':outcome);
  if(!updated)throw Error('ledger');
  const sealed=outcome==='unsent'?job.cipher:await cipher.seal(updated,ctx(job.owner,job.draw_key,job.revision));
  const state=outcome==='unsent'?'pending':'idle',t=now();
  const condition=outcome==='expired'?'lease_until<=?':'lease_until>?';
  const r=await one("UPDATE lab_late SET state=?,cipher=?,lease=NULL,lease_until=NULL,epoch=NULL WHERE owner=? AND draw_key=? AND revision=? AND cipher=? AND lease=? AND state='dispatching' AND "+condition+" RETURNING revision",state,sealed,job.owner,job.draw_key,job.revision,job.cipher,job.lease,t);
  return r?state:'unconfirmed';
 }
 return Object.freeze({sync,read,open,reserve,authorized,finish});
}
export {schema,createLateStore};
