// LAB ONLY. Indexed discovery of passes by any dependency, not just last date.
// Shares the publication wake protocol, not yet the ordinary delivery group.
const schema =`
CREATE TABLE lab_pass_routes(
 draw_key TEXT NOT NULL, owner TEXT NOT NULL, ticket_id TEXT NOT NULL,
 PRIMARY KEY(draw_key,owner,ticket_id),
 FOREIGN KEY(owner,ticket_id) REFERENCES lab_pass(owner,ticket_id) ON DELETE CASCADE
) WITHOUT ROWID;
CREATE INDEX lab_pass_route_owner ON lab_pass_routes(owner,ticket_id);
CREATE TRIGGER lab_pass_routes_insert AFTER INSERT ON lab_pass WHEN NEW.state='pending'
BEGIN
 INSERT INTO lab_pass_routes SELECT replace(value,':date:',':'),NEW.owner,NEW.ticket_id FROM json_each(NEW.dependencies);
END;
CREATE TRIGGER lab_pass_routes_update AFTER UPDATE OF dependencies ON lab_pass WHEN NEW.state='pending'
BEGIN
 DELETE FROM lab_pass_routes WHERE owner=NEW.owner AND ticket_id=NEW.ticket_id;
 INSERT INTO lab_pass_routes SELECT replace(value,':date:',':'),NEW.owner,NEW.ticket_id FROM json_each(NEW.dependencies);
END;
CREATE TRIGGER lab_pass_routes_terminal AFTER UPDATE OF state ON lab_pass WHEN NEW.state IN('sent','stopped','revoked')
BEGIN
 DELETE FROM lab_pass_routes WHERE owner=NEW.owner AND ticket_id=NEW.ticket_id;
END;
`;
function createPassQueue({db,store,dispatch,sendWake,nowSeconds,enabled=false,maxGroups=8}){
 if(!Number.isInteger(maxGroups)||maxGroups<1||maxGroups>10)throw Error('limit');
 const q=(s,...a)=>db.prepare(s).bind(...a);
 const type='compact-pass-wake-lab-v1',validDraw=x=>typeof x==='string'&&/^[A-Z]{4}:\d{4}-\d{2}-\d{2}$/.test(x);
 const now=()=>{const t=nowSeconds();if(!Number.isSafeInteger(t)||t<1)throw Error('clock');return t};
 const source=" FROM lab_pass_routes r JOIN lab_pass p ON p.owner=r.owner AND p.ticket_id=r.ticket_id JOIN lab_installations i ON i.id=p.owner WHERE r.draw_key=? AND i.enabled=1 AND i.expires_at>?";
 const pending=" AND p.state='pending' AND p.attempts<4 AND NOT EXISTS(SELECT 1 FROM json_each(p.dependencies) d LEFT JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':') WHERE e.epoch IS NULL OR e.ready<>1)";
 async function due(draw){
  const t=now(),row=await q("SELECT min(due) AS due FROM (SELECT min(p.available_at) AS due"+source+pending+" UNION ALL SELECT min(p.lease_until) AS due"+source+" AND p.state='dispatching')",draw,t,draw,t).first();
  if(!row||row.due!==null&&!Number.isSafeInteger(row.due))throw Error('due');
  return row.due;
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
 async function consume(m){
  const t=now();
  if(!enabled||!m||Object.keys(m).sort().join(',')!=='createdAt,draw,type'||m.type!==type||!validDraw(m.draw)||!Number.isSafeInteger(m.createdAt)||m.createdAt>t||t-m.createdAt>1800)return {state:'ignored',attempted:0,sent:0};
  let attempted=0,sent=0,progress=0;
  try{
   const leases=await q("SELECT p.owner,p.ticket_id"+source+" AND p.state='dispatching' AND p.lease_until<=? ORDER BY p.lease_until,p.owner,p.ticket_id LIMIT ?",m.draw,t,t,maxGroups).all();
   if(!leases.success||!Array.isArray(leases.results))throw Error('leases');
   for(const row of leases.results){
    if(now()-t>=15)break;
    attempted++;if(await store.expire(row.owner,row.ticket_id))progress++;
   }
   if(attempted<maxGroups&&now()-t<15){
    const at=now(),rows=await q("SELECT p.owner,p.ticket_id"+source+pending+" AND p.available_at<=? ORDER BY p.available_at,p.owner,p.ticket_id LIMIT ?",m.draw,at,at,maxGroups-attempted).all();
    if(!rows.success||!Array.isArray(rows.results))throw Error('candidates');
    for(const row of rows.results){
     if(now()-t>=15)break;
     attempted++;
     const result=await dispatch.process(row.owner,row.ticket_id);
     if(result==='sent')sent++;
     if(['sent','retry','stopped'].includes(result))progress++;
     if(['unsupported','unconfirmed'].includes(result))return {state:'fallback',attempted,sent};
    }
   }
   const next=await due(m.draw);
   if(next===null)return {state:'drained',attempted,sent};
   // Ready flags alone do not prove finality. If the checker disagrees,
   // stop this chain instead of spinning; durable work remains for recovery.
   if(!progress&&next<=now())return {state:'fallback',attempted,sent};
   return {state:await schedule(m.draw,m.createdAt,next),attempted,sent};
  }catch{return {state:'fallback',attempted,sent}}
 }
 return Object.freeze({start,consume});
}
export {schema,createPassQueue};
