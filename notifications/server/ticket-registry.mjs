// Internal production service. No public route; caller must use a trusted snapshot
// for projection/routing/eligibility and arrange reconciliation of late writes.
function createTicketRegistry({db,auth,cipher,project,ticketKeys,isPending,nowSeconds,snapshotRelease=null,requiredCoverage=null,compact=null}){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 if(snapshotRelease!==null&&(typeof snapshotRelease!=='string'||!/^[a-f0-9]{40}$/.test(snapshotRelease)))throw Error('invalid snapshot release');
 const guard=" AND EXISTS(SELECT 1 FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1')";
 const fence=guard+(snapshotRelease===null?'':' AND EXISTS(SELECT 1 FROM publication_checkpoint c JOIN publication_batches b ON b.release=c.release JOIN publication_attestations a ON a.release=c.release WHERE c.id=1 AND c.release=? AND b.state=\'done\' AND b.superseded_by IS NULL AND a.base_release=b.base_release AND a.events_json=b.events_json AND a.blocked_json=b.blocked_json) AND NOT EXISTS(SELECT 1 FROM publication_batches WHERE state=\'active\' AND superseded_by IS NULL)');
 const fenceArgs=snapshotRelease===null?[]:[snapshotRelease];
 async function current(){return !!await q("SELECT 1 AS valid WHERE 1=1"+fence,...fenceArgs).first()}

 const validId=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
 const validTicket=s=>typeof s==='string'&&/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(s);
 const validRevision=n=>Number.isSafeInteger(n)&&n>=1;
 function clock(){const n=nowSeconds();if(!Number.isSafeInteger(n)||n<0)throw Error('clock');return n}
 async function authorize(id,token,ticketId,revision){
  if(!validId(id)||!validTicket(ticketId)||!validRevision(revision))return null;
  const row=await q("SELECT id,credential_hash,expires_at FROM installations WHERE id=? AND platform='web'"+guard,id).first();
  return await auth.verify(row,id,token,clock())?row:null;
 }
 async function put({installationId:id,token,ticketId,revision,record}){
  const row=await authorize(id,token,ticketId,revision);if(!row)return 'unauthorized';
  if(snapshotRelease===null||!await current())return 'retry_publication';
  const projected=project(record);if(!projected)return 'unsupported';
  const keys=ticketKeys(projected);
  if(!Array.isArray(keys)||keys.length<1||keys.length>31||new Set(keys).size!==keys.length||keys.some(k=>typeof k!=='string'||!/^[A-Z]{4}:(?:date:\d{4}-\d{2}-\d{2}|round:\d{4}-\d{4}:\d{1,3})$/.test(k)))return 'unsupported';
  if(!await isPending(projected))return await current()?'not_pending':'retry_publication';
  // A ticket must not be reported as protected if its device registration
  // expires before the draw and a short publication grace period.
  const through=requiredCoverage===null?null:requiredCoverage(projected.drawDates,clock());
  if(requiredCoverage!==null&&(!Number.isSafeInteger(through)||through>row.expires_at))return 'coverage_insufficient';
  const head=await q("SELECT revision FROM ticket_heads WHERE installation_id=? AND ticket_id=?",id,ticketId).first();
  if(head&&head.revision>=revision)return 'stale';
  if(!head&&compact?.freshRegistration&&keys.length===1){
   const direct=await compact.registerFresh({owner:id,ticketId,revision,record:projected,route:keys[0],credentialHash:row.credential_hash,expiry:row.expires_at,snapshotRelease});
   if(direct!==null)return direct;
  }
  const sealed=await cipher.seal(projected,{installationId:id,ticketId,revision,purpose:'receipt'});
  const now=clock(),expiry=row.expires_at;
  if(expiry<=now)return 'unauthorized';
  if(requiredCoverage!==null){const updated=requiredCoverage(projected.drawDates,now);if(!Number.isSafeInteger(updated)||updated>expiry)return 'coverage_insufficient'}
  // Every write is fenced by the authenticated installation's current hash
  // and expiry. One transaction; any duplicate pending insert rolls it back.
  const statements=[
   q("INSERT INTO ticket_heads(installation_id,ticket_id,revision,state) SELECT id,?,?,'pending' FROM installations WHERE id=? AND credential_hash=? AND expires_at=? AND expires_at>?"+fence+" AND (EXISTS(SELECT 1 FROM ticket_heads WHERE installation_id=? AND ticket_id=?) OR (SELECT count(*) FROM ticket_heads WHERE installation_id=?)<100) ON CONFLICT(installation_id,ticket_id) DO UPDATE SET revision=excluded.revision,state='pending' WHERE ticket_heads.revision<excluded.revision RETURNING revision",ticketId,revision,id,row.credential_hash,expiry,now,...fenceArgs,id,ticketId,id),
   q("INSERT INTO pending_tickets(installation_id,ticket_id,revision,receipt_cipher,expires_at) SELECT h.installation_id,h.ticket_id,h.revision,?,? FROM ticket_heads h JOIN installations i ON i.id=h.installation_id WHERE h.installation_id=? AND h.ticket_id=? AND h.revision=? AND h.state='pending' AND i.credential_hash=? AND i.expires_at=? AND i.expires_at>?"+fence+" AND NOT EXISTS(SELECT 1 FROM pending_tickets p WHERE p.installation_id=h.installation_id AND p.ticket_id=h.ticket_id AND p.revision=h.revision) RETURNING revision",sealed,expiry,id,ticketId,revision,row.credential_hash,expiry,now,...fenceArgs),
   ...keys.map(k=>q("INSERT INTO draw_routes(draw_key,installation_id,ticket_id,revision) SELECT ?,p.installation_id,p.ticket_id,p.revision FROM pending_tickets p JOIN installations i ON i.id=p.installation_id WHERE p.installation_id=? AND p.ticket_id=? AND p.revision=? AND i.credential_hash=? AND i.expires_at=? AND i.expires_at>? AND p.receipt_cipher=?"+fence+" RETURNING draw_key",k,id,ticketId,revision,row.credential_hash,expiry,now,sealed,...fenceArgs))
  ];
  const out=await db.batch(statements);
  if(out.length!==statements.length||out.some(r=>r.success!==true||!Array.isArray(r.results)))throw Error('registration transaction');
  if(out.every(r=>r.results.length===0))return await current()?'conflict':'retry_publication';
  if(!out.every(r=>r.results.length===1))throw Error('registration invariant');
  return 'registered';
 }
 async function remove({installationId:id,token,ticketId,revision}){
  const row=await authorize(id,token,ticketId,revision);if(!row)return 'unauthorized';
  const now=clock();
  // Tombstone also prevents replay if deletion arrives before registration.
  const r=await q("INSERT INTO ticket_heads(installation_id,ticket_id,revision,state) SELECT id,?,?,'deleted' FROM installations WHERE id=? AND credential_hash=? AND expires_at=? AND expires_at>?"+guard+" AND (EXISTS(SELECT 1 FROM ticket_heads WHERE installation_id=? AND ticket_id=?) OR (SELECT count(*) FROM ticket_heads WHERE installation_id=?)<100) ON CONFLICT(installation_id,ticket_id) DO UPDATE SET revision=excluded.revision,state='deleted' WHERE ticket_heads.revision<excluded.revision RETURNING revision",ticketId,revision,id,row.credential_hash,row.expires_at,now,id,ticketId,id).all();
  if(r.success!==true||!Array.isArray(r.results))throw Error('deletion transaction');
  return r.results.length===1?'deleted':'conflict';
 }
 // Explicit synchronization of a locally committed edit. Never keep a prior
 // revision eligible when the new revision cannot be registered. A tombstone
 // consumes that revision; the client must allocate a newer one for a retry.
 // This is intentionally separate from put (which is non-destructive on failure).
 async function sync(request){
  const state=await put(request);
  if(!['unsupported','not_pending','coverage_insufficient','retry_publication'].includes(state))return state;
  const invalidation=await remove(request);
  if(invalidation!=='deleted')return invalidation;
  return 'invalidated_'+state;
 }
 return Object.freeze({put,remove,sync});
}
export {createTicketRegistry};
