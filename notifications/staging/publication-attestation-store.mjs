import {assertAttestation} from './publication-attestation.mjs';
import {createPublicationQueue} from './publication-queue.mjs';
const canonical=x=>Array.isArray(x)?x.map(canonical):x!==null&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
function createAttestationStore(db){
 const queue=createPublicationQueue(db),q=(sql,...args)=>db.prepare(sql).bind(...args);
 function fields(body,now){
  assertAttestation(body,now);
  const {ev,bl}=queue.validatePlan(body.plan,now);
  return {base:body.plan.from,release:body.plan.to,ev,bl,proof:JSON.stringify(canonical(body.proof))};
 }
 async function replay(body,now){
  const f=fields(body,now);
  const row=await q("SELECT a.base_release,a.events_json,a.blocked_json,a.proof_json,b.base_release AS batch_base,b.events_json AS batch_events,b.blocked_json AS batch_blocked,b.state,b.superseded_by FROM publication_attestations a JOIN publication_batches b ON b.release=a.release WHERE a.release=?",f.release).first();
  if(!row)return null;
  if(row.base_release!==f.base||row.events_json!==f.ev||row.blocked_json!==f.bl||row.proof_json!==f.proof||row.batch_base!==f.base||row.batch_events!==f.ev||row.batch_blocked!==f.bl||!['active','done'].includes(row.state))throw Error('attestation replay conflict');
  return {state:row.superseded_by===null?row.state:'superseded',duplicate:true};
 }
 async function submit(body,now){
  const f=fields(body,now),old=await replay(body,now);if(old)return old;
  const supersedes=body.proof.supersedes??null;
  const r=await q("INSERT INTO publication_attestations(release,base_release,created_at,events_json,blocked_json,proof_json) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM publication_checkpoint WHERE id=1 AND release=?) AND ((? IS NULL AND NOT EXISTS(SELECT 1 FROM publication_batches WHERE state='active' AND superseded_by IS NULL)) OR (? IS NOT NULL AND EXISTS(SELECT 1 FROM publication_batches WHERE state='active' AND superseded_by IS NULL AND release=?))) AND NOT EXISTS(SELECT 1 FROM publication_batches WHERE release=?) ON CONFLICT(release) DO NOTHING RETURNING release",f.release,f.base,now,f.ev,f.bl,f.proof,f.base,supersedes,supersedes,supersedes,f.release).all();
  if(r.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('attestation write failed');
  if(r.results.length===1){if(r.results[0].release!==f.release)throw Error('attestation write mismatch');return {state:'active',duplicate:false}}
  return replay(body,now);
 }
 return Object.freeze({checkpoint:queue.checkpoint,active:queue.active,replay,submit});
}
export {createAttestationStore};
