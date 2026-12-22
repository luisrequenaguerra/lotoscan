// Production API boundary. No live Worker, no admin endpoint, no staging origin.
const routes=Object.freeze({
 config:['invite','enrollment','config'],
 enroll:['installationId,invite,subscription,token','enrollment','enroll'],
 sync:['installationId,items,token','tickets','syncMany'],
 status:['installationId,revision,ticketId,token','tickets','status'],
 remove:['installationId,revision,ticketId,token','tickets','remove'],
 renew:['installationId,subscription,token','enrollment','renew'],
 capability:['installationId,subscription,token','enrollment','capability'],
 test:['installationId,subscription,token','diagnostic','request'],
 revoke:['installationId,token','enrollment','revoke']
});
const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const token=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const ticket=x=>typeof x==='string'&&/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(x)&&!x.startsWith('pilot-');
const revision=x=>Number.isSafeInteger(x)&&x>=1;
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===keys;
const maxBytes=65536;
async function readJson(body){
 if(!body)throw Error('missing body');
 const reader=body.getReader(),chunks=[];let total=0,done=false;
 try{
  for(let i=0;i<4096;i++){
   const r=await reader.read();
   if(r.done){done=true;break}
   if(!(r.value instanceof Uint8Array)||total+r.value.length>maxBytes)throw Error('body too large');
   total+=r.value.length;chunks.push(r.value);
  }
  if(!done||!total)throw Error('invalid body');
  const bytes=new Uint8Array(total);let offset=0;
  for(const c of chunks){bytes.set(c,offset);offset+=c.length}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 }finally{if(!done){try{await reader.cancel()}catch{}}reader.releaseLock()}
}
function createProductionHttp({makeRuntime,apiOrigin,appOrigin,appOrigins=[appOrigin]}){
 const httpsOrigin=s=>typeof s==='string'&&/^https:\/\/[^/]+$/.test(s)&&new URL(s).origin===s;
 if(typeof makeRuntime!=='function'||!httpsOrigin(apiOrigin)||!Array.isArray(appOrigins)||!appOrigins.length||!appOrigins.every(httpsOrigin)||apiOrigin.includes('staging'))throw Error('invalid production HTTP configuration');
 const allowedOrigins=new Set(appOrigins);
 const prefix='/v1/notifications/';
 return async function handle(request,env){
  const u=new URL(request.url);if(!u.pathname.startsWith(prefix))return null;
  const op=u.pathname.slice(prefix.length),route=Object.hasOwn(routes,op)?routes[op]:null;
  const headers={'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin'};
  const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers});
  // Deployment switch is separate from enrollment/ticket switches; default off.
  if(u.origin!==apiOrigin||u.search||!route||env?.LOTOSCAN_ENV!=='notifications-production-v1'||env.NOTIFICATIONS_API_ENABLED!=='1')return reply(404,{state:'not_found'});
  const requestOrigin=request.headers.get('Origin');
  if(!allowedOrigins.has(requestOrigin))return reply(403,{state:'request_rejected'});
  headers['Access-Control-Allow-Origin']=requestOrigin;
  if(['config','enroll'].includes(op)&&env.NOTIFICATIONS_ENROLLMENT_ENABLED!=='1'||['sync','status','remove','renew','capability'].includes(op)&&env.NOTIFICATIONS_TICKETS_ENABLED!=='1')return reply(404,{state:'not_found'});
  if(op==='test'&&(env.NOTIFICATIONS_TEST_ENABLED!=='1'||env.NOTIFICATIONS_DELIVERY_ENABLED!=='1'))return reply(404,{state:'not_found'});
  if(request.method==='OPTIONS'){
   if(request.headers.get('Access-Control-Request-Method')!=='POST'||(request.headers.get('Access-Control-Request-Headers')??'').toLowerCase().trim()!=='content-type')return reply(403,{state:'request_rejected'});
   return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600','Vary':'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'}});
  }
  if(request.method!=='POST'||request.headers.get('Content-Type')!=='application/json')return reply(403,{state:'request_rejected'});
  let input;
  try{input=await readJson(request.body)}catch{return reply(400,{state:'invalid'})}
  if(!exact(input,route[0]))return reply(400,{state:'invalid'});
  if(['config','enroll'].includes(op)&&!id(input.invite)||op!=='config'&&(!id(input.installationId)||!token(input.token)))return reply(400,{state:'invalid'});
  if(['status','remove'].includes(op)&&(!ticket(input.ticketId)||!revision(input.revision)))return reply(400,{state:'invalid'});
  if(op==='sync'&&(!Array.isArray(input.items)||input.items.length<1||input.items.length>4||input.items.some(x=>!exact(x,'record,revision,ticketId')||!ticket(x.ticketId)||!revision(x.revision)||!x.record||typeof x.record!=='object'||Array.isArray(x.record))||new Set(input.items.map(x=>x.ticketId)).size!==input.items.length))return reply(400,{state:'invalid'});
  try{
   const runtime=await makeRuntime(env);
   const result=await runtime[route[1]][route[2]](op==='config'?input.invite:input);
   return reply(200,{result});
  }catch{return reply(503,{state:'unavailable'})}
 };
}
export {createProductionHttp};
