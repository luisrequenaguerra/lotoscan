// Internal client coordinator; dependency-injected transport and consent.
// Never prompt for permission, enroll, schedule timers or access the network
// unless an explicit caller runs it. One serialized operation per instance.
function createPersonalSync({journal,transport,isEnabled}){
 let busy=false,singleNext=false;
 const active=()=>isEnabled()===true;
 async function reconcile(records){
  if(busy)return {state:'busy'};
  if(!active())return {state:'disabled'};
  if(!Array.isArray(records)||records.length>100)throw Error('wallet scope invalid');
  const ids=new Set();
  for(const record of records){
   if(!record||typeof record.id!=='string'||!/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(record.id)||ids.has(record.id))throw Error('wallet identity invalid');
   ids.add(record.id);
  }
  // The caller supplies the complete saved wallet, never a filtered UI list.
  // Read before changing anything: corrupt local data is not an empty wallet.
  const prior=journal.list();
  // Reconcile edits/removals before any outbound request.
  for(const e of prior)if(!ids.has(e.ticketId))journal.stage(e.ticketId,null);
  for(const record of records)journal.stage(record.id,record);
  return {state:'reconciled'};
 }
 async function flush(){
  if(busy)return {state:'busy',requests:0};
  if(!active())return {state:'disabled',requests:0};
  busy=true;
  let requests=0;
  try{
   // Recover at most four ambiguous operations per invocation. Never loop
   // on failed network, repeat the same mutation or retry a tombstone blindly.
   for(const e of journal.list().filter(x=>x.state==='ambiguous').slice(0,4)){
    if(!active())return {state:'disabled',requests};
    requests++;
    const status=await transport.status({ticketId:e.ticketId,revision:e.revision});
    journal.observe(e.ticketId,e.revision,status);
   }
   if(!active())return {state:'disabled',requests};
   // Explicit removals take priority over new subscriptions.
   const queued=journal.list().filter(e=>e.state==='queued');
   const removes=queued.filter(e=>e.op==='remove').slice(0,4);
   for(const e of removes){
    if(!active())return {state:'disabled',requests};
    if(!journal.markSent(e.ticketId,e.revision))continue;
    requests++;
    const result=await transport.remove({ticketId:e.ticketId,revision:e.revision});
    journal.acknowledge(e.ticketId,e.revision,result);
   }
   if(!active())return {state:'disabled',requests};
   const candidates=journal.list().filter(e=>e.state==='queued'&&e.op==='sync').slice(0,singleNext?1:4);
   const group=[];let routes=0;
   for(const e of candidates){
    const n=e.record?.drawDates?.length;
    if(!Number.isSafeInteger(n)||n<1||n>31)throw Error('invalid projected dates');
    if(group.length&&routes+n>8)break;
    group.push(e);routes+=n;
   }
   const sent=[];
   for(const e of group){
    if(!active())return {state:'disabled',requests};
    if(journal.markSent(e.ticketId,e.revision))sent.push(e);
   }
   if(sent.length&&active()){
    requests++;
    const result=await transport.syncMany(sent.map(({ticketId,revision,record})=>({ticketId,revision,record})));
    if(!Array.isArray(result)||result.length!==sent.length)throw Error('sync response ambiguous');
    sent.forEach((e,i)=>journal.acknowledge(e.ticketId,e.revision,result[i]));
    // If server limits change, preserve all intents and fall back to one
    // item on the next flush, rather than endlessly resending the same batch.
    if(result.every(x=>x==='split_required'))singleNext=true;else singleNext=false;
   }
   return {state:'completed',requests};
  }catch{return {state:'interrupted',requests}}finally{busy=false}
 }
 return Object.freeze({reconcile,flush});
}
export {createPersonalSync};
