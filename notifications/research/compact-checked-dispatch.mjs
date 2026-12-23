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
  // Match production transport: the one-use fence is called immediately
  // before the network request, AFTER encryption/other async preparation.
  let used=false,permitted=false,result;
  const beforeSend=async()=>{
   if(used)return false;used=true;
   permitted=await store.authorized(draw,row.owner,row.revision,row.epoch,lease,nowSeconds(),reserved);
   return permitted;
  };
  try{result=await send({owner:row.owner,ticketIds:members.map(m=>m.ticketId),...(typeof reserved.endpointCipher==='string'?{endpointCipher:reserved.endpointCipher}:{})},beforeSend)}
  catch{result={outcome:'unknown'}}
  const t=nowSeconds();
  if(result?.outcome==='not_authorized'&&used&&!permitted){
   return await store.releaseUnsent(draw,row.owner,row.revision,lease,t)?'not_authorized':'unconfirmed';
  }
  // An explicit rejection can be retried; a timeout, lost response or 5xx
  // cannot, because the push service might already have accepted the notice.
  const delay=Math.max(60*2**(reserved.attempts-1),result?.retryAfterSeconds??0);
  if(used&&permitted&&result?.outcome==='transient'&&result.status===429&&reserved.attempts<4&&Number.isSafeInteger(delay)&&delay<=86400){
   return await store.defer429(draw,row.owner,row.revision,lease,t,t+delay)?'retry':'unconfirmed';
  }
  const final=used&&permitted&&result?.outcome==='accepted'?'sent':'stopped';
  return await store.settle(draw,row.owner,row.revision,lease,t,final)?final:'unconfirmed';
 }
 return Object.freeze({process});
}
export {createCheckedDispatch};
