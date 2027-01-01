import {productionGuard} from './delivery-fence.mjs';
function createReconciler({store,openReceipt,makeChecker,nowSeconds,batchSize=1,batchInstallation=null}){
 if(!Number.isInteger(batchSize)||batchSize<1||batchSize>6||batchSize>1&&typeof store.queueMany!=='function')throw Error('reconciliation batch configuration');
 if(batchInstallation!==null&&(typeof batchInstallation!=='string'||!/^[a-f0-9]{32}$/.test(batchInstallation)))throw Error('reconciliation batch installation');
 const limit=25,states=new Set(['won','lost','matched_unpaid']);
 const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
 function validCursor(c){return c===null||(c&&validId(c.installation_id)&&(typeof c.ticket_id==='string'&&/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(c.ticket_id))&&Number.isSafeInteger(c.revision)&&c.revision>0)}
 // Internal only. trustedPublication is a server-side dependency, never parsed from HTTP.
 // Caller must verify immutable publication identity, content and digest.
 async function page(trustedPublication,cursor=null){
  if(!trustedPublication||!Array.isArray(trustedPublication.keys)||trustedPublication.keys.length<1||trustedPublication.keys.length>2||new Set(trustedPublication.keys).size!==trustedPublication.keys.length||!trustedPublication.keys.every(k=>typeof k==='string'&&/^[A-Z]{4}:(date:\d{4}-\d{2}-\d{2}|round:\d{4}-\d{4}:[1-9]\d{0,2})$/.test(k))||!validCursor(cursor))throw Error('invalid reconciliation scope');
  const now=nowSeconds();if(!Number.isSafeInteger(now)||now<0||now>Number.MAX_SAFE_INTEGER-86400)throw Error('invalid clock');
  const checker=makeChecker(trustedPublication.snapshot);
  const rows=await store.candidates(trustedPublication.keys,cursor,now,limit+1);
  if(!Array.isArray(rows)||rows.length>limit+1)throw Error('invalid candidate page');
  const work=rows.slice(0,limit);
  const stats={examined:work.length,pending:0,queued:0,skipped:0,errors:0};
  for(const row of work)if(!validCursor(row)||row===null||typeof row.receipt_cipher!=='string')throw Error('invalid candidate');
  async function check(row){
   const projected=await openReceipt(row.receipt_cipher,{installationId:row.installation_id,ticketId:row.ticket_id,revision:row.revision,purpose:'receipt'});
   const out=checker.check([{...projected,id:row.ticket_id}]);
   if(out.length!==1||out[0].id!==row.ticket_id)throw Error('invalid checker output');
   return states.has(out[0].state);
  }
  for(let offset=0;offset<work.length;){
   const row=work[offset];
   let size=1;
   if(batchSize>1&&(batchInstallation===null||row.installation_id===batchInstallation)){
    while(size<batchSize&&offset+size<work.length&&work[offset+size].installation_id===row.installation_id)size++;
   }
   const wave=work.slice(offset,offset+size);offset+=size;
   if(size===1){
    try{
     if(!await check(row)){stats.pending++;continue}
     const settledAt=nowSeconds();
     if(!Number.isSafeInteger(settledAt)||settledAt<now||settledAt>Number.MAX_SAFE_INTEGER-86400)throw Error('invalid clock');
     if(await store.queue(row,settledAt,settledAt+86400))stats.queued++;else stats.skipped++;
    }catch{stats.errors++}
    continue;
   }
   const checked=await Promise.allSettled(wave.map(check)),ready=[];
   for(let i=0;i<checked.length;i++){
    const r=checked[i];
    if(r.status!=='fulfilled')stats.errors++;
    else if(!r.value)stats.pending++;
    else ready.push(wave[i]);
   }
   if(!ready.length)continue;
   try{
    const settledAt=nowSeconds();
    if(!Number.isSafeInteger(settledAt)||settledAt<now||settledAt>Number.MAX_SAFE_INTEGER-86400)throw Error('invalid clock');
    const outcomes=await store.queueMany(ready,settledAt,settledAt+86400);
    if(!Array.isArray(outcomes)||outcomes.length!==ready.length||outcomes.some(x=>typeof x!=='boolean'))throw Error('queue outcomes');
    for(const accepted of outcomes)if(accepted)stats.queued++;else stats.skipped++;
   }catch{stats.errors+=ready.length}
  }
  const last=work.at(-1);
  return {stats,nextCursor:rows.length>limit?{installation_id:last.installation_id,ticket_id:last.ticket_id,revision:last.revision}:null};
 }
 return Object.freeze({page});
}
function createReconciliationStore(db, installationId=null, lease=null){
 if(lease===null||(!/^[a-f0-9]{40}$/.test(lease.release)||typeof lease.draw_key!=='string'||!/^[a-f0-9]{32}$/.test(lease.lease_token)||!Number.isSafeInteger(lease.attempts)||lease.attempts<1))throw Error('invalid reconciliation lease');
 if(installationId!==null&&(typeof installationId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(installationId)))throw Error('invalid reconciliation scope');
 function statement(row,now,expires){
  if(installationId!==null&&row.installation_id!==installationId)throw Error('out of scope');
   const sql="INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) SELECT p.installation_id,p.ticket_id,p.revision,?,? FROM pending_tickets p JOIN installations i ON i.id=p.installation_id JOIN ticket_heads h ON h.installation_id=p.installation_id AND h.ticket_id=p.ticket_id AND h.revision=p.revision WHERE "+productionGuard+" AND i.platform='web' AND p.installation_id=? AND p.ticket_id=? AND p.revision=? AND p.receipt_cipher=? AND p.expires_at>? AND i.expires_at>? AND h.state='pending'"+(lease===null?"":" AND EXISTS(SELECT 1 FROM publication_jobs j JOIN publication_batches b ON b.release=j.release JOIN publication_attestations a ON a.release=b.release WHERE a.base_release=b.base_release AND a.events_json=b.events_json AND a.blocked_json=b.blocked_json AND j.release=? AND j.draw_key=? AND j.lease_token=? AND j.attempts=? AND j.state='leased' AND j.lease_until>? AND b.state='active' AND b.superseded_by IS NULL)")+" ON CONFLICT(installation_id,ticket_id,revision) DO NOTHING RETURNING ticket_id";
   return db.prepare(sql).bind(now,expires,row.installation_id,row.ticket_id,row.revision,row.receipt_cipher,now,now,...(lease===null?[]:[lease.release,lease.draw_key,lease.lease_token,lease.attempts,now]));
 }
 function accepted(r,row){
  if(r.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('queue failed');
  if(r.results.length===1&&r.results[0].ticket_id!==row.ticket_id)throw Error('queue identity');
  return r.results.length===1;
 }
 return Object.freeze({
  async candidates(keys,cursor,now,limit){
   const slots=keys.map(()=>'?').join(',');
   // Group by candidate identity, so a ticket matching both a date and a round is
   // checked once. Keyset pagination stays valid when earlier rows are deleted.
   const sql="WITH candidates AS (SELECT DISTINCT r.installation_id,r.ticket_id,r.revision FROM draw_routes r WHERE r.draw_key IN ("+slots+")"+(installationId!==null?" AND r.installation_id=?":"")+(cursor?" AND (r.installation_id,r.ticket_id,r.revision)>(?,?,?)":"")+") SELECT p.installation_id,p.ticket_id,p.revision,p.receipt_cipher FROM candidates c JOIN pending_tickets p ON p.installation_id=c.installation_id AND p.ticket_id=c.ticket_id AND p.revision=c.revision JOIN installations i ON i.id=p.installation_id JOIN ticket_heads h ON h.installation_id=p.installation_id AND h.ticket_id=p.ticket_id AND h.revision=p.revision WHERE "+productionGuard+" AND i.platform='web' AND p.expires_at>? AND i.expires_at>? AND h.state='pending' ORDER BY c.installation_id,c.ticket_id,c.revision LIMIT ?";
   const args=[...keys,...(installationId!==null?[installationId]:[]),...(cursor?[cursor.installation_id,cursor.ticket_id,cursor.revision]:[]),now,now,limit];
   const r=await db.prepare(sql).bind(...args).all();if(r.success!==true)throw Error('candidate query failed');return r.results;
  },
  async queue(row,now,expires){return accepted(await statement(row,now,expires).all(),row)},
  async queueMany(members,now,expires){
   if(!Array.isArray(members)||members.length<1||members.length>6||new Set(members.map(r=>JSON.stringify([r.installation_id,r.ticket_id,r.revision]))).size!==members.length)throw Error('queue batch scope');
   // Exactly the same atomic INSERT and existing correction/revision triggers.
   // If the result is uncertain, publication retry re-reads remaining pending rows.
   const results=await db.batch(members.map(row=>statement(row,now,expires)));
   if(!Array.isArray(results)||results.length!==members.length)throw Error('queue batch');
   return results.map((r,i)=>accepted(r,members[i]));
  }
 });
}
export {createReconciler,createReconciliationStore};
