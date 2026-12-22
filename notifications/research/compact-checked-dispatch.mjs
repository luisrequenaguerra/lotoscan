// Isolated research only: no Worker entrypoint, no real provider, no auth API.
// D1 mutation savings depend on not persisting a separate "checked" state.
// All group members must be final; unsupported/mixed groups remain pending.
function createCheckedDispatch({store,snapshot,evaluate,nowSeconds,randomToken,send}){
 const terminal=new Set(['won','lost','matched_unpaid']);
 async function process(draw,row){
  const members=await snapshot.open(row.owner,draw,row.revision,row.cipher);
  const results=await evaluate(members);
  if(!Array.isArray(results)||results.length!==members.length||!results.every((r,i)=>r?.ticketId===members[i].ticketId&&r.revision===members[i].revision))throw Error('checker identity mismatch');
  if(!results.every(r=>terminal.has(r.state)))return 'pending';
  const lease=randomToken(),now=nowSeconds();
  const reserved=await store.reserveChecked(draw,row.owner,row.revision,row.epoch,row.cipher,lease,now);
  if(!reserved)return 'stale';
  // This check is immediately before the transport call. A revocation racing
  // an already-started network request cannot retract the transmitted notice.
  if(!await store.authorized(draw,row.owner,row.revision,row.epoch,lease,nowSeconds())){
   await store.releaseUnsent(draw,row.owner,row.revision,lease,nowSeconds());
   return 'not_authorized';
  }
  let outcome;
  try{outcome=await send({owner:row.owner,ticketIds:members.map(m=>m.ticketId)})}
  catch{outcome='unknown'}
  // Never resend an ambiguous transport. Explicit 429 retry policy is not
  // implemented in this fast path; it is a blocker for production adoption.
  const final=outcome==='accepted'?'sent':'stopped';
  return await store.settle(draw,row.owner,row.revision,lease,nowSeconds(),final)?final:'unconfirmed';
 }
 return Object.freeze({process});
}
export {createCheckedDispatch};
