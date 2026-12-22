// RESEARCH ONLY: queue signals contain a public draw key, never tickets,
// endpoints, owners or ciphertext. No live Cloudflare binding.
function createCompactQueueLab({store,dispatchForDraw,sendWake,nowSeconds,enabled=false,maxGroups=10,maxSeconds=15}){
 if(!Number.isInteger(maxGroups)||maxGroups<1||maxGroups>10||!Number.isInteger(maxSeconds)||maxSeconds<1||maxSeconds>20)throw Error('invalid limits');
 const type='compact-draw-lab-wake-v1',drawOk=x=>typeof x==='string'&&/^[A-Z]{4}:\d{4}-\d{2}-\d{2}$/.test(x);
 const maxDelay=600,maxAge=1800;
 function now(){const t=nowSeconds();if(!Number.isSafeInteger(t)||t<=0)throw Error('invalid clock');return t}
 async function schedule(draw,createdAt,next){
  const t=now();
  if(next===null)return 'idle';
  const delay=Math.max(0,next-t);
  if(delay>maxDelay||t+delay-createdAt>maxAge)return 'fallback';
  await sendWake({type,draw,createdAt},{delaySeconds:delay});
  return delay?'deferred':'continued';
 }
 async function start(draw){
  if(!enabled)return 'disabled';
  if(!drawOk(draw))throw Error('invalid draw');
  try{return await schedule(draw,now(),await store.nextAt(draw))}catch{return 'fallback'}
 }
 async function consume(message){
  const t=now();
  if(!enabled||!message||Object.keys(message).sort().join(',')!=='createdAt,draw,type'||message.type!==type||!drawOk(message.draw)||!Number.isSafeInteger(message.createdAt)||message.createdAt>t||t-message.createdAt>maxAge)return {state:'ignored',attempted:0,sent:0};
  const draw=message.draw;let attempted=0,sent=0,progress=0;
  try{
   // An interrupted transport is terminal when its lease expires; never
   // repeat a possibly accepted push.
   for(const row of await store.expired(draw,t,maxGroups)){
    if(now()-t>=maxSeconds)break;
    attempted++;
    if(await store.expire(draw,row.owner,row.revision,now()))progress++;
   }
   if(attempted<maxGroups&&now()-t<maxSeconds){
    const rows=await store.queueCandidates(draw,maxGroups-attempted,now());
    // Resolve the checker against a trusted immutable draw epoch before use.
    // The row epoch is also checked atomically by the dispatch store.
    for(const row of rows){
     if(now()-t>=maxSeconds)break;
     attempted++;
     const dispatch=await dispatchForDraw(draw,row.epoch);
     const result=await dispatch.process(draw,row);
     if(result==='sent')sent++;
     if(result==='pending'){
      if(await store.blockIncomplete(draw,row))progress++;
     }else if(['sent','retry','stopped','not_authorized'].includes(result))progress++;
     else if(result==='unconfirmed')return {state:'fallback',attempted,sent};
    }
   }
   const next=await store.nextAt(draw);
   if(next===null)return {state:'drained',attempted,sent};
   // A concurrent claim or stale snapshot can cause a no-progress cycle.
   // Do not spin immediately: a future lease/retry may schedule safely;
   // otherwise use the periodic recovery path.
   if(!progress&&next<=now())return {state:'fallback',attempted,sent};
   return {state:await schedule(draw,message.createdAt,next),attempted,sent};
  }catch{return {state:'fallback',attempted,sent}}
 }
 return Object.freeze({start,consume});
}
export {createCompactQueueLab};
