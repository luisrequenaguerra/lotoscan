// Lab only: atomic all-or-none reservation of an already checked plan.
// The existing single-draw dispatcher must not operate on these rows.
function createGroupReserve({db,nowSeconds}){
 const q=(s,...a)=>db.prepare(s).bind(...a);
 const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
 function keys(rows){
  if(!Array.isArray(rows)||rows.length<1||rows.length>5||new Set(rows.map(r=>r.draw)).size!==rows.length||rows.some(r=>typeof r.draw!=='string'||!Number.isSafeInteger(r.revision)||!Number.isSafeInteger(r.epoch)||typeof r.cipher!=='string'))throw Error('invalid rows');
  return rows.flatMap(r=>[r.draw,r.revision,r.epoch,r.cipher]);
 }
 const match=rows=>rows.map(()=>"(p.draw_key=? AND p.revision=? AND e.epoch=? AND p.cipher=?)").join(' OR ');
 async function reserve(owner,rows,lease){
  if(!id(owner)||!id(lease))throw Error('identity');
  const t=nowSeconds(),a=keys(rows);
  const sql="WITH chosen AS MATERIALIZED (SELECT p.draw_key,e.epoch FROM lab_owner_draw p JOIN lab_draw_epoch e USING(draw_key) JOIN lab_installations i ON i.id=p.owner WHERE p.owner=? AND i.enabled=1 AND i.expires_at>? AND p.state='pending' AND p.attempts<4 AND p.available_at<=? AND e.ready=1 AND (p.blocked_epoch IS NULL OR p.blocked_epoch<>e.epoch) AND NOT EXISTS(SELECT 1 FROM lab_owner_draw x WHERE x.owner=p.owner AND x.state='dispatching') AND ("+match(rows)+")) UPDATE lab_owner_draw SET state='dispatching',epoch=(SELECT epoch FROM chosen WHERE chosen.draw_key=lab_owner_draw.draw_key),lease=?,lease_until=?,attempts=attempts+1 WHERE owner=? AND draw_key IN (SELECT draw_key FROM chosen) AND (SELECT count(*) FROM chosen)=? RETURNING draw_key,attempts,(SELECT generation FROM lab_installations WHERE id=lab_owner_draw.owner) AS generation,(SELECT endpoint_cipher FROM lab_installations WHERE id=lab_owner_draw.owner) AS endpointCipher";
  const r=await q(sql,owner,t,t,...a,lease,t+120,owner,rows.length).all();
  if(!r.success||!Array.isArray(r.results))throw Error('reserve failed');
  if(!r.results.length)return null;
  if(r.results.length!==rows.length)throw Error('partial reserve');
  const {generation,endpointCipher}=r.results[0];
  if(!r.results.every(x=>x.generation===generation&&x.endpointCipher===endpointCipher))throw Error('endpoint mismatch');
  return {owner,rows,lease,generation,endpointCipher,attempts:Math.max(...r.results.map(x=>x.attempts))};
 }
 async function authorized(job){
  const t=nowSeconds(),a=keys(job.rows);
  const r=await q("SELECT count(*) AS n FROM lab_owner_draw p JOIN lab_draw_epoch e USING(draw_key) JOIN lab_installations i ON i.id=p.owner WHERE p.owner=? AND p.state='dispatching' AND p.lease=? AND p.lease_until>? AND p.epoch=e.epoch AND e.ready=1 AND i.enabled=1 AND i.expires_at>? AND i.generation=? AND i.endpoint_cipher=? AND ("+match(job.rows)+")",job.owner,job.lease,t,t,job.generation,job.endpointCipher,...a).first();
  return r?.n===job.rows.length;
 }
 async function settle(job,outcome,retryAfter=0){
  if(!['accepted','unsent','retry429','unknown'].includes(outcome))throw Error('outcome');
  const t=nowSeconds();
  let state=outcome==='accepted'?'sent':'stopped',next=0,undo=0;
  if(outcome==='unsent'){state='pending';undo=1}
  if(outcome==='retry429'&&job.attempts<4){
   const delay=Math.max(60*2**(job.attempts-1),retryAfter);
   if(Number.isSafeInteger(delay)&&delay<=86400){state='pending';next=t+delay}
  }
  const r=await q("UPDATE lab_owner_draw SET state=?,cipher=CASE WHEN ?='pending' THEN cipher ELSE NULL END,epoch=CASE WHEN ?='pending' THEN NULL ELSE epoch END,lease=NULL,lease_until=NULL,available_at=?,attempts=max(0,attempts-?) WHERE owner=? AND lease=? AND lease_until>? AND state='dispatching' RETURNING draw_key",state,state,state,next,undo,job.owner,job.lease,t).all();
  if(!r.success||r.results.length!==job.rows.length)return 'unconfirmed';
  return state==='pending'?(undo?'not_authorized':'retry'):state;
 }
 return Object.freeze({reserve,authorized,settle});
}
export {createGroupReserve};
