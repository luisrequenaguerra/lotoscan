import {createPublicationGate} from './publication-gate.mjs';
const signedText=createPublicationGate({}).signedText;
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const time=n=>Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER-86400;
const keyOk=s=>typeof s==='string'&&/^(BONO|LAPR|EMIL|EDMS|ELGR|LAQU|QGOL|LOTU|QUPL|LNAC):\d{4}-\d{2}-\d{2}$/.test(s);
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
const cursorOk=c=>c===null||(c&&Object.keys(c).sort().join(',')==='installation_id,revision,ticket_id'&&id(c.installation_id)&&(typeof c.ticket_id==='string'&&/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(c.ticket_id))&&Number.isSafeInteger(c.revision)&&c.revision>0);
const canonical=x=>Array.isArray(x)?x.map(canonical):x!==null&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const json=x=>JSON.stringify(canonical(x));
function createPublicationQueue(db){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 async function one(sql,...args){const r=await q(sql,...args).all();if(r.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('queue write failed');return r.results[0]??null}
 async function checkpoint(){return (await q('SELECT release FROM publication_checkpoint WHERE id=1').first())?.release??null}
 async function initialize(release){if(!hex(release,40))throw Error('invalid baseline');await one('INSERT INTO publication_checkpoint VALUES (1,?) ON CONFLICT(id) DO NOTHING RETURNING release',release);return (await checkpoint())===release}
 function validatePlan(plan,now){
  if(!time(now)||!hex(plan?.from,40)||!hex(plan?.to,40)||plan.from===plan.to||!Array.isArray(plan.conflicts)||plan.conflicts.length||!Array.isArray(plan.events)||!Array.isArray(plan.blocked)||plan.events.length>128||plan.blocked.length>128)throw Error('invalid or conflicting plan');
  const keys=new Set(),events=[],blocked=[];
  for(const item of plan.events){
   const d=item?.draft;if(!d||Object.hasOwn(d,'issuedAt')||d.release!==plan.to||!keyOk(item.key)||item.key!==d.code+':'+d.date||keys.has(item.key)||!['new','updated'].includes(item.kind))throw Error('invalid event');
   signedText({...d,issuedAt:now});keys.add(item.key);events.push({key:item.key,kind:item.kind,draft:d});
  }
  for(const item of plan.blocked){if(!keyOk(item?.key)||keys.has(item.key)||typeof item.drawId!=='string'||!/^\d{10}$/.test(item.drawId)||!['result_quality','sports_identity','horse_complement_missing'].includes(item.reason))throw Error('invalid blocked draw');keys.add(item.key);blocked.push({key:item.key,drawId:item.drawId,reason:item.reason});}
  const sort=(a,b)=>a.key<b.key?-1:a.key>b.key?1:0;const ev=json(events.sort(sort)),bl=json(blocked.sort(sort));
  return {ev,bl};
 }
 async function active(){return (await q("SELECT release FROM publication_batches WHERE state='active' AND superseded_by IS NULL").first())?.release??null}
 async function submit(plan,now){
  const {ev,bl}=validatePlan(plan,now);
  const existing=()=>q("SELECT base_release,events_json,blocked_json,CASE WHEN superseded_by IS NULL THEN state ELSE 'superseded' END AS state FROM publication_batches WHERE release=?",plan.to).first();
  function replay(row){if(row.base_release!==plan.from||row.events_json!==ev||row.blocked_json!==bl)throw Error('publication replay mismatch');return {state:row.state,duplicate:true};}
  let row=await existing();if(row)return replay(row);
  row=await one("INSERT INTO publication_batches(release,base_release,created_at,events_json,blocked_json) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM publication_checkpoint WHERE id=1 AND release=?) AND NOT EXISTS(SELECT 1 FROM publication_batches WHERE state='active' AND superseded_by IS NULL) ON CONFLICT(release) DO NOTHING RETURNING state",plan.to,plan.from,now,ev,bl,plan.from);
  if(row)return {state:row.state,duplicate:false};
  row=await existing();return row?replay(row):null;
 }
 async function claim(token,now){
  if(!hex(token,32)||!time(now))throw Error('invalid lease');
  const row=await one("UPDATE publication_jobs SET state='leased',lease_token=?,lease_until=?,attempts=attempts+1 WHERE (release,draw_key)=(SELECT j.release,j.draw_key FROM publication_jobs j JOIN publication_batches b ON b.release=j.release WHERE b.state='active' AND b.superseded_by IS NULL AND ((j.state='queued' AND j.available_at<=?) OR (j.state='leased' AND j.lease_until<=?)) ORDER BY CASE WHEN j.state='leased' THEN j.lease_until ELSE j.available_at END,j.draw_key LIMIT 1) RETURNING release,draw_key,draft_json,cursor_json,attempts,lease_token,lease_until",token,now+120,now,now);
  if(!row)return null;return {...row,draft:JSON.parse(row.draft_json),cursor:row.cursor_json===null?null:JSON.parse(row.cursor_json)};
 }
 function leaseArgs(job,now){if(!time(now)||!hex(job?.release,40)||!keyOk(job?.draw_key)||!hex(job?.lease_token,32)||!Number.isSafeInteger(job.attempts)||job.attempts<1)throw Error('invalid job');return [job.release,job.draw_key,job.lease_token,job.attempts,now]}
 const match=" WHERE release=? AND draw_key=? AND state='leased' AND lease_token=? AND attempts=? AND lease_until>? AND EXISTS(SELECT 1 FROM publication_batches b WHERE b.release=publication_jobs.release AND b.state='active' AND b.superseded_by IS NULL) RETURNING draw_key";
 async function progress(job,page,now){
  const args=leaseArgs(job,now);if(!cursorOk(page?.nextCursor)||page?.stats?.errors!==0)throw Error('page not safely completed');
  if(page.compactContinuation===true){
   // Internal authenticated reconciliation only. Keep the durable cursor
   // unchanged; each compact tick removes or restores at most one group.
   if(!cursorOk(job.cursor)||json(page.nextCursor)!==json(job.cursor))throw Error('compact continuation cursor');
   return !!await one("UPDATE publication_jobs SET state='queued',available_at=?,attempts=0,lease_token=NULL,lease_until=NULL,last_error=NULL"+match,now,...args);
  }
  if(page.nextCursor!==null){const c=page.nextCursor,old=job.cursor;if(!cursorOk(old)||old&&!(c.installation_id>old.installation_id||c.installation_id===old.installation_id&&(c.ticket_id>old.ticket_id||c.ticket_id===old.ticket_id&&c.revision>old.revision)))throw Error('cursor did not advance');}
  return !!await one("UPDATE publication_jobs SET state=?,available_at=?,attempts=0,lease_token=NULL,lease_until=NULL,cursor_json=?,last_error=NULL"+match,page.nextCursor===null?'done':'queued',now,page.nextCursor===null?null:json(page.nextCursor),...args);
 }
 async function fail(job,reason,now){
  const args=leaseArgs(job,now);if(!['publication','reconciliation','storage'].includes(reason))throw Error('invalid failure');
  const delay=Math.min(3600,30*2**Math.min(7,job.attempts-1));
  return !!await one("UPDATE publication_jobs SET state='queued',available_at=?,lease_token=NULL,lease_until=NULL,last_error=?"+match,now+delay,reason,...args);
 }
 async function finish(release){if(!hex(release,40))throw Error('invalid release');return !!await one("UPDATE publication_batches SET state='done' WHERE release=? AND state='active' AND superseded_by IS NULL AND NOT EXISTS(SELECT 1 FROM publication_jobs WHERE release=? AND state<>'done') RETURNING release",release,release)}
 async function replaceActive(oldRelease,plan,now){
  if(!hex(oldRelease,40)||oldRelease===plan?.to)throw Error('invalid replacement');
  const {ev,bl}=validatePlan(plan,now);
  const r=await one("INSERT INTO publication_replacements(old_release,new_release,base_release,created_at,events_json,blocked_json) VALUES(?,?,?,?,?,?) RETURNING new_release",oldRelease,plan.to,plan.from,now,ev,bl);
  return r?.new_release===plan.to;
 }
 async function owns(job,now){
  const args=leaseArgs(job,now);
  return !!await q("SELECT 1 AS valid FROM publication_jobs j JOIN publication_batches b ON b.release=j.release WHERE j.release=? AND j.draw_key=? AND j.state='leased' AND j.lease_token=? AND j.attempts=? AND j.lease_until>? AND b.state='active' AND b.superseded_by IS NULL",...args).first();
 }
 return Object.freeze({checkpoint,initialize,submit,claim,progress,fail,finish,active,replaceActive,owns,validatePlan});
}
export {createPublicationQueue};
