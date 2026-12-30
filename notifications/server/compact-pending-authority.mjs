// One-group bridge, isolated integration rehearsal. No public activation.
// The shared production outbox continues to be the only sender.
import {productionGuard,publicationClear} from './delivery-fence.mjs';
const dateKey=/^[A-Z]{4}:date:\d{4}-\d{2}-\d{2}$/;
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
function createCompactPendingAuthority({db,sourceCipher,compactCipher,nowSeconds}){
 if(sourceCipher===compactCipher)throw Error('distinct compact cipher required');
 const clock=()=>{const t=nowSeconds();if(!Number.isSafeInteger(t)||t<1)throw Error('clock');return t};
 const q=(s,...a)=>db.prepare(s).bind(...a);
 async function all(s,...a){const r=await q(s,...a).all();if(r?.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('compact authority storage');return r.results}
 async function take(owner){
  if(!hex(owner,32))throw Error('owner');
  const t=clock();
  // The slot and the source rows are verified in the same statement by SQL.
  const rows=await all(`INSERT INTO compact_pending_authority(slot,installation_id,token,route,revision,envelope,members,state)
   SELECT 1,s.installation_id,s.token,json_extract(s.payload,'$[0].route'),json_extract(s.payload,'$[0].revision'),json_extract(s.payload,'$[0].envelope'),json_extract(s.payload,'$[0].members'),'compact'
   FROM compact_cutover_shadow s JOIN installations i ON i.id=s.installation_id
   WHERE s.slot=1 AND s.installation_id=? AND s.state='ready' AND s.expires_at>? AND i.expires_at>? AND json_array_length(s.payload)=1
   AND json_array_length(json_extract(s.payload,'$[0].members'))=(SELECT count(*) FROM pending_tickets WHERE installation_id=i.id)
   AND NOT EXISTS(SELECT 1 FROM notices WHERE installation_id=i.id AND status='queued')
   AND NOT EXISTS(SELECT 1 FROM notification_deliveries WHERE installation_id=i.id AND state IN('prepared','dispatching'))
   AND ${publicationClear} ON CONFLICT(slot) DO NOTHING RETURNING slot`,owner,t,t);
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
  const row=await q("SELECT * FROM compact_pending_authority WHERE slot=1 AND state='compact' AND installation_id=? AND "+productionGuard,owner).first();
  if(!row)return null;
  const value=await readGroup(row);
  return value.members.find(m=>m.ticketId===ticketId&&m.revision===revision)??null;
 }
 async function restore({owner=null,keys=null,job=null,credentialHash=null,expired=false}={}){
  if(owner!==null&&!hex(owner,32))throw Error('owner');
  const publication=job!==null;
  if(publication&&(!hex(job.release,40)||!hex(job.lease_token,32)||typeof job.draw_key!=='string'||!Number.isSafeInteger(job.attempts)||job.attempts<1||!Array.isArray(keys)||keys.length<1||keys.length>2))throw Error('publication lease');
  if(!publication&&keys!==null||credentialHash!==null&&(!hex(credentialHash,64)||owner===null||publication||expired)||expired&&(owner!==null||publication))throw Error('restore scope');
  const row=await db.prepare("SELECT * FROM compact_pending_authority WHERE slot=1 AND state='compact'").first();
  if(!row||owner!==null&&row.installation_id!==owner||publication&&!keys.includes(row.route))return 'absent';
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
  const result=await all("UPDATE compact_pending_authority SET state='restoring',restore_payload=? WHERE slot=1 AND installation_id=? AND token=? AND state='compact' AND envelope=? AND "+fence+" RETURNING slot",body,row.installation_id,row.token,row.envelope,...args);
  if(result.length===1)return 'restored';
  // A concurrent restoration or revocation is harmless. Otherwise retry
  // through the existing publication job, never silently skip the group.
  const current=await db.prepare("SELECT 1 AS present FROM compact_pending_authority WHERE slot=1 AND token=?").bind(row.token).first();
  if(current)throw Error('compact restoration deferred');
  return 'absent';
 }
 return Object.freeze({take,restore,readMember});
}
export {createCompactPendingAuthority};
