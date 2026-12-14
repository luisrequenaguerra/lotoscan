import {keyPaths} from './pilot-key-generation.mjs';
function createStagingWorker({randomId,nowSeconds,registrySmoke,pipelineSmoke,publicationDbSmoke,activationCheck,baselineInitialization,publishedDataCheck,pilotKeyGeneration}){
 const validSecret=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 function authorized(header,secret){
  if(!validSecret(secret)||typeof header!=='string'||!header.startsWith('Bearer '))return false;
  const token=header.slice(7);if(!validSecret(token))return false;
  let diff=0;for(let i=0;i<64;i++)diff|=token.charCodeAt(i)^secret.charCodeAt(i);
  return diff===0;
 }
 const response=(status,body)=>({status,body});
 async function smoke(db){
  const guard=await db.prepare("SELECT environment FROM notification_test_guard WHERE id=1").first();
  if(guard?.environment!=='lotoscan-notifications-staging-v1')throw Error('Missing staging guard');
  const id=randomId(),other=randomId(),now=nowSeconds();
  if(!/^[a-f0-9]{32}$/.test(id)||!/^[a-f0-9]{32}$/.test(other)||id===other||!Number.isSafeInteger(now)||now<0)throw Error('Invalid runtime');
  const expiry=now+600;
  const q=(sql,...params)=>db.prepare(sql).bind(...params);
  // One transaction including cleanup. Only fixed synthetic data is accepted.
  const statements=[
   q("INSERT INTO installations VALUES (?, ?, 'web', 'synthetic-only', ?)",id,'0'.repeat(64),expiry),
   q("INSERT INTO installations VALUES (?, ?, 'web', 'synthetic-only', ?)",other,'0'.repeat(64),expiry),
   q("INSERT INTO ticket_heads VALUES (?, 'fixture', 1, 'pending')",id),
   q("INSERT INTO ticket_heads VALUES (?, 'fixture', 1, 'pending')",other),
   q("INSERT INTO pending_tickets VALUES (?, 'fixture', 1, 'synthetic-only', ?)",id,expiry),
   q("INSERT INTO pending_tickets VALUES (?, 'fixture', 1, 'synthetic-only', ?)",other,expiry),
   q("INSERT INTO draw_routes VALUES ('TEST:fixture', ?, 'fixture', 1)",id),
   q("INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) VALUES (?, 'fixture', 1, ?, ?)",id,now,expiry),
   q("INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) VALUES (?, 'fixture', 1, ?, ?)",id,now,expiry),
   q("SELECT (SELECT count(*) FROM notices WHERE installation_id=?) AS notices, (SELECT count(*) FROM pending_tickets WHERE installation_id=?) AS pending, (SELECT count(*) FROM draw_routes WHERE installation_id=?) AS routes, (SELECT state FROM ticket_heads WHERE installation_id=? AND ticket_id='fixture') AS head, (SELECT count(*) FROM pending_tickets WHERE installation_id=?) AS other_pending",id,id,id,id,other),
   q("DELETE FROM installations WHERE id IN (?, ?)",id,other),
   q("SELECT (SELECT count(*) FROM installations WHERE id IN (?,?)) + (SELECT count(*) FROM pending_tickets WHERE installation_id IN (?,?)) + (SELECT count(*) FROM notices WHERE installation_id IN (?,?)) + (SELECT count(*) FROM ticket_heads WHERE installation_id IN (?,?)) + (SELECT count(*) FROM draw_routes WHERE installation_id IN (?,?)) AS remaining",id,other,id,other,id,other,id,other,id,other)
  ];
  const result=await db.batch(statements);
  if(!Array.isArray(result)||result.length!==statements.length||result.some(r=>r?.success!==true))throw Error('Failed batch');
  const x=result[9].results?.[0],y=result[11].results?.[0];
  const checks={uniqueNotice:x?.notices===1,removedPending:x?.pending===0,removedRoutes:x?.routes===0,closedRevision:x?.head==='closed',isolatedInstallation:x?.other_pending===1,cleanup:y?.remaining===0};
  return {ok:Object.values(checks).every(Boolean),checks};
 }
 async function handle(request,env){
  // Never mount production routes or accept customer data.
  if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||!validSecret(env?.STAGING_SECRET)||!env?.NOTIFICATIONS_DB)return response(503,{ok:false,error:'unavailable'});
  if(!authorized(request.authorization,env.STAGING_SECRET))return response(401,{ok:false,error:'unauthorized'});
  if(request.method!=='POST'||(request.path!=='/internal/smoke'&&!(request.path==='/internal/registry-smoke'&&typeof registrySmoke==='function')&&!(request.path==='/internal/pipeline-smoke'&&typeof pipelineSmoke==='function')&&!(request.path==='/internal/publication-db-smoke'&&typeof publicationDbSmoke==='function')&&!(request.path==='/internal/activation-check'&&typeof activationCheck==='function')&&!(request.path==='/internal/initialize-publication'&&typeof baselineInitialization==='function')&&!(request.path==='/internal/published-data-check'&&typeof publishedDataCheck==='function')&&!(Object.hasOwn(keyPaths,request.path)&&typeof pilotKeyGeneration==='function'))||request.hasQuery)return response(404,{ok:false,error:'not_found'});
  let phase='request';
  const report=p=>{if(['guard','publication','engine','fixture_write','reconcile','grouping','verification','cleanup'].includes(p))phase=p};
  try{
   const nonEmpty=typeof request.hasBody==='function'?await request.hasBody():request.hasBody;
   if(nonEmpty!==false)return response(404,{ok:false,error:'not_found'});
   if(Object.hasOwn(keyPaths,request.path)){const result=await pilotKeyGeneration(env,request.path);return result.ok?{status:200,body:result.value,type:'text/plain'}:response(500,result)}
   const result=request.path==='/internal/published-data-check'?await publishedDataCheck(env):request.path==='/internal/initialize-publication'?await baselineInitialization(env):request.path==='/internal/activation-check'?await activationCheck(env.NOTIFICATIONS_DB):request.path==='/internal/publication-db-smoke'?await publicationDbSmoke(env.NOTIFICATIONS_DB):request.path==='/internal/pipeline-smoke'?await pipelineSmoke(env.NOTIFICATIONS_DB,report):request.path==='/internal/registry-smoke'?await registrySmoke(env.NOTIFICATIONS_DB):await smoke(env.NOTIFICATIONS_DB);return response(result.ok?200:500,result)}
  catch{return response(500,request.path==='/internal/pipeline-smoke'?{ok:false,error:'smoke_failed',phase}:{ok:false,error:'smoke_failed'})}
 }
 return Object.freeze({handle});
}
async function hasNonEmptyBody(body){
 if(body===null)return false;
 const reader=body.getReader();
 try{
  // Some HTTP clients represent an empty POST as a non-null empty stream.
  // Never buffer an arbitrary request body; reject on the first non-empty chunk.
  for(let i=0;i<8;i++){
   const {done,value}=await reader.read();
   if(done)return false;
   if(!(value instanceof Uint8Array)||value.byteLength>0)return true;
  }
  return true;
 }finally{try{reader.releaseLock()}catch{}}
}
export {createStagingWorker,hasNonEmptyBody};
