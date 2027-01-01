// Multi-group bridge, isolated integration rehearsal. No public activation.
// The shared production outbox continues to be the only sender.
import {productionGuard,publicationClear} from './delivery-fence.mjs';
const dateKey=/^[A-Z]{4}:date:\d{4}-\d{2}-\d{2}$/;
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
function createCompactPendingAuthority({db,sourceCipher,compactCipher,nowSeconds,freshRegistration=false,randomToken=()=>crypto.randomUUID().replaceAll('-','')}){
 if(sourceCipher===compactCipher)throw Error('distinct compact cipher required');
 const clock=()=>{const t=nowSeconds();if(!Number.isSafeInteger(t)||t<1)throw Error('clock');return t};
 const q=(s,...a)=>db.prepare(s).bind(...a);
 async function all(s,...a){const r=await q(s,...a).all();if(r?.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('compact authority storage');return r.results}
 async function take(owner,route=null){
  if(!hex(owner,32)||route!==null&&!dateKey.test(route))throw Error('owner or route');
  const t=clock();
  // The slot and the source rows are verified in the same statement by SQL.
  const rows=await all(`INSERT INTO compact_pending_authority(installation_id,token,route,revision,envelope,members,state)
   SELECT s.installation_id,s.token,json_extract(g.value,'$.route'),json_extract(g.value,'$.revision'),json_extract(g.value,'$.envelope'),json_extract(g.value,'$.members'),'compact'
   FROM compact_cutover_shadow s JOIN installations i ON i.id=s.installation_id JOIN json_each(s.payload) g
   WHERE s.slot=1 AND s.installation_id=? AND s.state='ready' AND s.expires_at>? AND i.expires_at>?
   AND (? IS NULL OR json_extract(g.value,'$.route')=?)
   AND NOT EXISTS(SELECT 1 FROM compact_pending_authority c WHERE c.installation_id=s.installation_id AND c.route=json_extract(g.value,'$.route'))
   AND NOT EXISTS(SELECT 1 FROM notices WHERE installation_id=i.id AND status='queued')
   AND NOT EXISTS(SELECT 1 FROM notification_deliveries WHERE installation_id=i.id AND state IN('prepared','dispatching'))
   AND ${publicationClear} ORDER BY json_extract(g.value,'$.route') LIMIT 1 ON CONFLICT DO NOTHING RETURNING slot`,owner,t,t,route,route);
  return rows.length===1?'compact':'legacy';
 }
 async function readGroup(row){
  if(!dateKey.test(row.route)||!hex(row.installation_id,32)||!hex(row.token,32)||!Number.isSafeInteger(row.revision)||row.revision<1)throw Error('compact identity');
  const value=await compactCipher.open(row.envelope,{installationId:row.installation_id,ticketId:'compact-cutover-v1-'+row.route.replaceAll(':','-'),revision:row.revision,purpose:'receipt'});
  if(value?.v!==1||value.route!==row.route||!Array.isArray(value.members)||value.members.length<1||value.members.length>10)throw Error('compact envelope');
  const manifest=value.members.map(({ticketId,revision,expiresAt})=>({ticketId,revision,expiresAt}));
  if(JSON.stringify(manifest)!==row.members||new Set(manifest.map(m=>m.ticketId)).size!==manifest.length)throw Error('compact manifest');
  return value;
 }
 // Only after ticket service authenticates owner. No representation changes.
 async function readMember(owner,ticketId,revision){
  if(!hex(owner,32)||!Number.isSafeInteger(revision)||revision<1)throw Error('compact identity');
  const row=await q("SELECT c.* FROM compact_pending_authority c WHERE state='compact' AND installation_id=? AND "+productionGuard+" AND EXISTS(SELECT 1 FROM json_each(c.members) m WHERE json_extract(m.value,'$.ticketId')=? AND json_extract(m.value,'$.revision')=?)",owner,ticketId,revision).first();
  if(!row)return null;
  const value=await readGroup(row);
  return value.members.find(m=>m.ticketId===ticketId&&m.revision===revision)??null;
 }
 async function restore({owner=null,keys=null,job=null,credentialHash=null,expired=false,ticketId=null,selectedToken=null}={}){
  if(owner!==null&&!hex(owner,32))throw Error('owner');
  const publication=job!==null;
  if(publication&&(!hex(job.release,40)||!hex(job.lease_token,32)||typeof job.draw_key!=='string'||!Number.isSafeInteger(job.attempts)||job.attempts<1||!Array.isArray(keys)||keys.length<1||keys.length>2))throw Error('publication lease');
  if(!publication&&keys!==null||credentialHash!==null&&(!hex(credentialHash,64)||owner===null||publication||expired)||expired&&(owner!==null||publication))throw Error('restore scope');
  if(selectedToken!==null&&!hex(selectedToken,32)||ticketId!==null&&(owner===null||typeof ticketId!=='string'))throw Error('restore selector');
  const predicates=["c.state='compact'"],parameters=[];
  if(owner!==null){predicates.push("c.installation_id=?");parameters.push(owner)}
  if(publication){predicates.push("c.route IN ("+keys.map(()=>'?').join(',')+")");parameters.push(...keys)}
  if(selectedToken!==null){predicates.push("c.token=?");parameters.push(selectedToken)}
  if(expired){predicates.push("EXISTS(SELECT 1 FROM json_each(c.members) m WHERE json_extract(m.value,'$.expiresAt')<=?)");parameters.push(clock())}
  // Prefer the exact edited member; new receipts may restore the first
  // group, while all unrelated groups remain in their current representation.
  const order=ticketId===null?"c.slot":"CASE WHEN EXISTS(SELECT 1 FROM json_each(c.members) m WHERE json_extract(m.value,'$.ticketId')=?) THEN 0 ELSE 1 END,c.slot";
  if(ticketId!==null)parameters.push(ticketId);
  const row=await q("SELECT c.* FROM compact_pending_authority c WHERE "+predicates.join(" AND ")+" ORDER BY "+order+" LIMIT 1",...parameters).first();
  if(!row)return 'absent';
  const value=await readGroup(row);
  if(expired&&!value.members.some(m=>m.expiresAt<=clock()))return 'absent';
  const payload=[];
  for(const m of value.members){
   if(!Number.isSafeInteger(m.expiresAt)||m.expiresAt<1||!Number.isSafeInteger(m.revision)||m.revision<1)throw Error('compact member');
   const cipher=await sourceCipher.seal(m.record,{installationId:row.installation_id,ticketId:m.ticketId,revision:m.revision,purpose:'receipt'});
   payload.push({ticketId:m.ticketId,revision:m.revision,expiresAt:m.expiresAt,cipher});
  }
  const body=JSON.stringify(payload);
  if(new TextEncoder().encode(body).length>60000)throw Error('restore payload bound');
  const t=clock();
  const fence=publication?productionGuard+" AND EXISTS(SELECT 1 FROM publication_jobs j JOIN publication_batches b ON b.release=j.release JOIN publication_attestations a ON a.release=b.release WHERE j.release=? AND j.draw_key=? AND j.lease_token=? AND j.attempts=? AND j.lease_until>? AND j.state='leased' AND b.state='active' AND b.superseded_by IS NULL AND a.base_release=b.base_release AND a.events_json=b.events_json AND a.blocked_json=b.blocked_json)":credentialHash!==null?productionGuard+" AND EXISTS(SELECT 1 FROM installations i WHERE i.id=compact_pending_authority.installation_id AND i.credential_hash=? AND i.expires_at>?)":expired?productionGuard+" AND EXISTS(SELECT 1 FROM json_each(compact_pending_authority.members) m WHERE json_extract(m.value,'$.expiresAt')<=?)":publicationClear;
  const args=publication?[job.release,job.draw_key,job.lease_token,job.attempts,t]:credentialHash!==null?[credentialHash,t]:expired?[t]:[];
  const result=await all("UPDATE compact_pending_authority SET state='restoring',restore_payload=? WHERE slot=? AND installation_id=? AND token=? AND state='compact' AND envelope=? AND "+fence+" RETURNING slot",body,row.slot,row.installation_id,row.token,row.envelope,...args);
  if(result.length===1)return 'restored';
  // A concurrent restoration or revocation is harmless. Otherwise retry
  // through the existing publication job, never silently skip the group.
  const current=await db.prepare("SELECT 1 AS present FROM compact_pending_authority WHERE token=?").bind(row.token).first();
  if(current)throw Error('compact restoration deferred');
  return 'absent';
 }
 // Evaluate one bounded group against the already authenticated snapshot.
 // Partial results or expired members fall back to the original registry.
 // Correctable notices keep the original per-ticket encrypted provenance.
 async function settleDirect({publication,job,makeChecker}){
  if(!hex(job?.release,40)||!hex(job?.lease_token,32)||typeof job.draw_key!=='string'||!Number.isSafeInteger(job.attempts)||job.attempts<1||!Array.isArray(publication?.keys)||publication.keys.length<1||publication.keys.length>2||typeof makeChecker!=='function')throw Error('direct publication scope');
  const row=await q("SELECT c.*,i.expires_at AS installation_expiry FROM compact_pending_authority c JOIN installations i ON i.id=c.installation_id WHERE c.state='compact' AND c.route IN ("+publication.keys.map(()=>'?').join(',')+") ORDER BY c.route,c.installation_id,c.slot LIMIT 1",...publication.keys).first();
  if(!row)return {state:'absent',queued:0};
  const value=await readGroup(row),t=clock();
  const fallback=async()=>{await restore({keys:publication.keys,job,selectedToken:row.token});return {state:'fallback',queued:0}};
  if(row.installation_expiry<=t||value.members.some(m=>!Number.isSafeInteger(m.expiresAt)||m.expiresAt<=t))return fallback();
  const checked=makeChecker(publication.snapshot).check(value.members.map(m=>({...m.record,id:m.ticketId})));
  if(!Array.isArray(checked)||checked.length!==value.members.length||checked.some((r,i)=>r?.id!==value.members[i].ticketId))throw Error('compact checker identity');
  if(checked.some(r=>!['won','lost','matched_unpaid'].includes(r.state)))return fallback();
  const payload=[];
  for(const m of value.members)payload.push({ticketId:m.ticketId,revision:m.revision,expiresAt:m.expiresAt,cipher:await sourceCipher.seal(m.record,{installationId:row.installation_id,ticketId:m.ticketId,revision:m.revision,purpose:'receipt'})});
  const body=JSON.stringify(payload),now=clock();
  if(now<t||now>Number.MAX_SAFE_INTEGER-86400)throw Error('direct clock');
  if(new TextEncoder().encode(body).length>60000||row.installation_expiry<=now||value.members.some(m=>m.expiresAt<=now))return fallback();
  const result=await all(`INSERT INTO compact_direct_settlement(slot,token,installation_id,route,ready_at,expires_at,members)
   SELECT c.slot,c.token,c.installation_id,c.route,?,?,? FROM compact_pending_authority c JOIN installations i ON i.id=c.installation_id
   WHERE c.slot=? AND c.token=? AND c.installation_id=? AND c.envelope=? AND c.state='compact' AND i.expires_at>?
   AND ${productionGuard}
   AND EXISTS(SELECT 1 FROM publication_jobs j JOIN publication_batches b ON b.release=j.release JOIN publication_attestations a ON a.release=b.release
   WHERE j.release=? AND j.draw_key=? AND j.lease_token=? AND j.attempts=? AND j.lease_until>? AND j.state='leased' AND b.state='active' AND b.superseded_by IS NULL
   AND a.base_release=b.base_release AND a.events_json=b.events_json AND a.blocked_json=b.blocked_json)
   RETURNING slot`,now,now+86400,body,row.slot,row.token,row.installation_id,row.envelope,now,job.release,job.draw_key,job.lease_token,job.attempts,now);
  if(result.length===1)return {state:'queued',queued:value.members.length};
  // Re-read on a lost race. A live group with a lost lease must not be skipped.
  const current=await q("SELECT 1 AS present FROM compact_pending_authority WHERE token=?",row.token).first();
  if(current)throw Error('compact direct settlement deferred');
  return {state:'absent',queued:0};
 }
 async function hasMatching(keys){
  if(!Array.isArray(keys)||keys.length<1||keys.length>2)throw Error('compact route scope');
  return !!await q("SELECT 1 AS present FROM compact_pending_authority WHERE state='compact' AND route IN ("+keys.map(()=>'?').join(',')+") LIMIT 1",...keys).first();
 }
 // Only invoked after the original registry's authenticated eligibility
 // and coverage checks. Fresh IDs append directly to a bounded group.
 async function registerFresh({owner,ticketId,revision,record,route,credentialHash,expiry,snapshotRelease}){
  if(!freshRegistration||!dateKey.test(route))return null;
  if(!hex(owner,32)||!hex(credentialHash,64)||!hex(snapshotRelease,40)||!Number.isSafeInteger(revision)||revision<1||!Number.isSafeInteger(expiry)||expiry<1||typeof ticketId!=='string')throw Error('fresh compact identity');
  const group=await q("SELECT * FROM compact_pending_authority WHERE installation_id=? AND route=? AND state='compact'",owner,route).first();
  const members=group?(await readGroup(group)).members:[];
  if(members.length>=10||members.some(m=>m.ticketId===ticketId))return null;
  const groupRevision=group?group.revision+1:1;
  if(!Number.isSafeInteger(groupRevision))return null;
  const next=[...members,{ticketId,revision,expiresAt:expiry,record}],manifest=JSON.stringify(next.map(({ticketId,revision,expiresAt})=>({ticketId,revision,expiresAt})));
  let envelope;
  try{envelope=await compactCipher.seal({v:1,route,members:next},{installationId:owner,ticketId:'compact-cutover-v1-'+route.replaceAll(':','-'),revision:groupRevision,purpose:'receipt'})}catch{return null}
  const token=randomToken(),now=clock();
  if(!hex(token,32)||expiry<=now)return 'conflict';
  // CAS on the old group token plus current credential and checkpoint.
  // Concurrent append returns conflict rather than overwriting a sibling.
  const result=await all(`INSERT INTO compact_registration_command(token,installation_id,route,old_token,revision,envelope,members,ticket_id,ticket_revision,receipt_expiry)
   SELECT ?,i.id,?,?,?,?,?,?,?,? FROM installations i
   WHERE i.id=? AND i.platform='web' AND i.credential_hash=? AND i.expires_at=? AND i.expires_at>?
   AND ${publicationClear} AND EXISTS(SELECT 1 FROM publication_checkpoint WHERE id=1 AND release=?)
   AND NOT EXISTS(SELECT 1 FROM ticket_heads h WHERE h.installation_id=i.id AND h.ticket_id=?)
   AND (SELECT count(*) FROM ticket_heads h WHERE h.installation_id=i.id)<100
   AND ((? IS NULL AND NOT EXISTS(SELECT 1 FROM compact_pending_authority c WHERE c.installation_id=i.id AND c.route=?))
   OR EXISTS(SELECT 1 FROM compact_pending_authority c WHERE c.installation_id=i.id AND c.route=? AND c.token=? AND c.state='compact'))
   RETURNING token`,token,route,group?.token??null,groupRevision,envelope,manifest,ticketId,revision,expiry,owner,credentialHash,expiry,now,snapshotRelease,ticketId,group?.token??null,route,route,group?.token??null);
  if(result.length===1)return 'registered';
  // Distinguish publication movement from an ordinary CAS conflict.
  const current=await q("SELECT 1 AS valid WHERE "+publicationClear+" AND EXISTS(SELECT 1 FROM publication_checkpoint WHERE id=1 AND release=?)",snapshotRelease).first();
  return current?'conflict':'retry_publication';
 }
 return Object.freeze({take,restore,readMember,settleDirect,hasMatching,freshRegistration,registerFresh});
}
export {createCompactPendingAuthority};
