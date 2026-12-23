// Lab only: discover owners due for a given public draw and dispatch all
// eligible draws for each owner. No live queues or network.
function createGroupQueue({db,dispatch,store,sendWake,nowSeconds,enabled=false}){
 const q=(s,...a)=>db.prepare(s).bind(...a);
 const type='compact-group-wake-lab-v1',validDraw=x=>typeof x==='string'&&/^[A-Z]{4}:\d{4}-\d{2}-\d{2}$/.test(x);
 const source=" FROM lab_owner_draw p INDEXED BY lab_due_work JOIN lab_draw_epoch e USING(draw_key) JOIN lab_group_publications g ON g.draw_key=e.draw_key AND g.epoch=e.epoch JOIN lab_installations i ON i.id=p.owner WHERE p.draw_key=? AND e.ready=1 AND p.state IN('pending','prepared') AND p.state='pending' AND p.attempts<4 AND (p.blocked_epoch IS NULL OR p.blocked_epoch<>e.epoch) AND i.enabled=1 AND i.expires_at>? AND NOT EXISTS(SELECT 1 FROM lab_owner_draw x WHERE x.owner=p.owner AND x.state='dispatching')";
 const now=()=>{const t=nowSeconds();if(!Number.isSafeInteger(t)||t<=0)throw Error('clock');return t};
 async function due(draw){
  const t=now();
  const r=await q("SELECT min(due) AS due FROM (SELECT (SELECT max(p.available_at,g.published_at+120)"+source+" ORDER BY p.available_at,p.owner LIMIT 1) AS due UNION ALL SELECT (SELECT p.lease_until FROM lab_owner_draw p INDEXED BY lab_expired_work JOIN lab_installations i ON i.id=p.owner WHERE p.draw_key=? AND p.state='dispatching' AND i.enabled=1 AND i.expires_at>? ORDER BY p.lease_until,p.owner LIMIT 1))",draw,t,draw,t).first();
  if(!r||r.due!==null&&!Number.isSafeInteger(r.due))throw Error('due');
  return r.due;
 }
 async function schedule(draw,createdAt,next){
  if(next===null)return 'idle';
  const t=now(),delay=Math.max(0,next-t);
  if(delay>600||t+delay-createdAt>1800)return 'fallback';
  await sendWake({type,draw,createdAt},{delaySeconds:delay});
  return delay?'deferred':'continued';
 }
 async function start(draw){
  if(!enabled)return 'disabled';
  if(!validDraw(draw))throw Error('draw');
  try{return await schedule(draw,now(),await due(draw))}catch{return 'fallback'}
 }
 async function consume(message){
  const t=now();
  if(!enabled||!message||Object.keys(message).sort().join(',')!=='createdAt,draw,type'||message.type!==type||!validDraw(message.draw)||!Number.isSafeInteger(message.createdAt)||message.createdAt>t||t-message.createdAt>1800)return {state:'ignored',attempted:0,sent:0};
  const draw=message.draw;let attempted=0,sent=0,progress=0;
  try{
   for(const row of await store.expired(draw,t,10)){
    if(now()-t>=15)break;
    attempted++;
    if(await store.expire(draw,row.owner,row.revision,now()))progress++;
   }
   if(attempted<10&&now()-t<15){
    const at=now();
    const r=await q("SELECT p.owner"+source+" AND p.available_at<=? AND g.published_at<=?-120 ORDER BY p.available_at,p.owner LIMIT ?",draw,at,at,at,10-attempted).all();
    if(!r.success||!Array.isArray(r.results))throw Error('discovery');
    for(const row of r.results){
     if(now()-t>=15)break;
     attempted++;
     const result=await dispatch.process(row.owner);
     if(result.state==='sent')sent++;
     progress+=result.blocked??0;
     if(['sent','retry','stopped','not_authorized'].includes(result.state))progress++;
     if(['unconfirmed','unsupported_overlap','unsupported_size'].includes(result.state))return {state:'fallback',attempted,sent};
    }
   }
   const next=await due(draw);
   if(next===null)return {state:'drained',attempted,sent};
   if(!progress&&next<=now())return {state:'fallback',attempted,sent};
   return {state:await schedule(draw,message.createdAt,next),attempted,sent};
  }catch{return {state:'fallback',attempted,sent}}
 }
 return Object.freeze({start,consume});
}
export {createGroupQueue};
