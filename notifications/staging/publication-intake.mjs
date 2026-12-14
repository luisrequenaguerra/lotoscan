function createPublicationIntake({queue,nowSeconds,verify,decodeJson,verifyPublished,isAncestor}){
 const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
 const shape=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join(',')===keys;
 const result=(status,body)=>({status,body});
 const error=(status,code)=>result(status,{ok:false,error:code});
 async function handle({timestamp,signature,bytes}){
  const now=nowSeconds();
  if(!Number.isSafeInteger(now)||now<0||typeof timestamp!=='string'||!/^[1-9]\d{0,12}$/.test(timestamp)||Math.abs(now-Number(timestamp))>300||!hex(signature,64)||!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>98304)return error(401,'unauthorized');
  if(!await verify(timestamp,bytes,signature))return error(401,'unauthorized');
  let body;try{body=decodeJson(bytes)}catch{return error(400,'invalid_request')}
  if(shape(body,'op,v')&&body.v===1&&body.op==='status')return result(200,{ok:true,checkpoint:await queue.checkpoint(),active:await queue.active()});
  if(!shape(body,'op,plan,v')||body.v!==1||body.op!=='submit'||!shape(body.plan,'blocked,conflicts,events,from,to'))return error(400,'invalid_request');
  const p=body.plan;
  if(!hex(p.from,40)||!hex(p.to,40)||p.from===p.to||!Array.isArray(p.events)||p.events.length>128||!Array.isArray(p.blocked)||p.blocked.length>128||!Array.isArray(p.conflicts)||p.conflicts.length)return error(400,'invalid_plan');
  try{queue.validatePlan(p,now)}catch{return error(400,'invalid_plan')}
  const base=await queue.checkpoint(),active=await queue.active();
  if(base===null)return error(409,'baseline_required');
  if(base===p.to&&active===null)return result(200,{ok:true,state:'done',duplicate:true});
  if(base!==p.from)return error(409,'checkpoint_changed');
  if(active===p.to){
   try{const r=await queue.submit(p,now);return r?result(200,{ok:true,...r}):error(409,'checkpoint_changed')}catch{return error(409,'plan_conflict')}
  }
  // Old successful deployments cannot replace a newer active release.
  if(!await isAncestor(base,p.to)||active!==null&&!await isAncestor(active,p.to))return error(409,'not_successor');
  await verifyPublished(p.to);
  // All writes recheck the checkpoint and active lease conditions in SQL.
  if(active!==null){
   try{if(!await queue.replaceActive(active,p,nowSeconds()))return error(409,'replacement_wait')}catch{return error(409,'replacement_wait')}
   return result(202,{ok:true,state:'active',duplicate:false});
  }
  try{
   const r=await queue.submit(p,nowSeconds());return r?result(r.duplicate?200:202,{ok:true,...r}):error(409,'checkpoint_changed');
  }catch{return error(409,'plan_conflict')}
 }
 return Object.freeze({handle});
}
export {createPublicationIntake};
