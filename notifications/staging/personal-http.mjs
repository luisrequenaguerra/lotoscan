// Same-origin personal pilot transport; disabled until explicit activation.
import {demoId,demoRecord} from './personal-demo-fixture.mjs';
import {manualId,manualRecord,allowedDate,manualPilotEnabled} from './personal-manual-record.mjs';
import {makePersonalRuntime} from './personal-runtime.mjs';
import {readIntakeBytes} from './publication-intake-crypto.mjs';
const origin='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev';
const routes=Object.freeze({
 config:['invite','enrollment','config'],
 enroll:['installationId,invite,subscription,token','enrollment','enroll'],
 renew:['installationId,subscription,token','renewal','renew'],
 sync:['installationId,items,token','tickets','syncMany'],
 status:['installationId,revision,ticketId,token','tickets','status'],
 remove:['installationId,revision,ticketId,token','tickets','remove'],
 revoke:['installationId,token','revocation','revoke'],
 // Old cached clients cannot register a different receipt under the same revision.
 'manual-sync':['bets,drawDate,installationId,reintegro,revision,token','tickets','sync'],
 'manual-status':['installationId,revision,token','tickets','status'],
 'manual-remove':['installationId,revision,token','tickets','remove'],
 'demo-third-sync':['installationId,revision,token','tickets','sync'],
 'demo-status':['installationId,revision,token','tickets','status'],
 'demo-remove':['installationId,revision,token','tickets','remove']
});
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
function createPersonalHttp(makeRuntime=makePersonalRuntime,nowMs=()=>Date.now()){
 return async function handle(request,env){
  const u=new URL(request.url),prefix='/personal/api/';
  if(!u.pathname.startsWith(prefix))return null;
  const op=u.pathname.slice(prefix.length),route=Object.hasOwn(routes,op)?routes[op]:null;
  if(!route||u.origin!==origin||u.search||env?.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PERSONAL_PILOT_ENABLED!=='1'||env.PERSONAL_KEY_SETUP_PAGE!=='0'||env.PUBLICATION_PILOT_MODE!=='attested-general-staging')return response(404,{state:'not_found'});
  // Enrollment-only stage: do not accept receipts or renewal until separately enabled.
  const demo=op.startsWith('demo-'),manual=op.startsWith('manual-');
  if(manual&&!manualPilotEnabled(env))return response(404,{state:'not_found'});
  if(env.PERSONAL_MANUAL_PILOT_ENABLED==='1'&&['sync','status','remove'].includes(op))return response(404,{state:'not_found'});
  if(demo?env.PERSONAL_DEMO_TICKET_ENABLED!=='1':!['config','enroll','revoke'].includes(op)&&env.PERSONAL_TICKET_API_ENABLED!=='1')return response(404,{state:'not_found'});
  if(request.method!=='POST'||request.headers.get('content-type')!=='application/json'||request.headers.get('origin')!==origin)return response(403,{state:'request_rejected'});
  let input;
  try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIntakeBytes(request.body)))}catch{return response(400,{state:'invalid'})}
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!==route[0])return response(400,{state:'invalid'});
  if(op==='config'||op==='enroll'){
   if(typeof input.invite!=='string'||!/^[a-f0-9]{32}$/.test(input.invite))return response(400,{state:'invalid'});
  }
  if(op!=='config'&&(typeof input.installationId!=='string'||!/^[a-f0-9]{32}$/.test(input.installationId)||typeof input.token!=='string'||!/^[a-f0-9]{64}$/.test(input.token)))return response(400,{state:'invalid'});
  if(op==='sync'&&(!Array.isArray(input.items)||input.items.length<1||input.items.length>4||input.items.some(x=>x?.ticketId===demoId)))return response(400,{state:'invalid'});
  if(!demo&&['status','remove'].includes(op)&&input.ticketId===demoId)return response(400,{state:'invalid'});
  if((demo||manual)&&(!Number.isSafeInteger(input.revision)||input.revision<1))return response(400,{state:'invalid'});
  let entered;
  if(op==='manual-sync'){
   try{if(input.drawDate!==env.PERSONAL_MANUAL_DRAW_DATE||!allowedDate(input.drawDate,nowMs()))throw Error('date');entered=manualRecord(input.drawDate,input.bets,input.reintegro)}catch{return response(400,{state:'invalid'})}
  }
  try{
   const runtime=await makeRuntime(env);
   const payload=manual?{installationId:input.installationId,token:input.token,ticketId:manualId,revision:input.revision,...(entered?{record:entered}:{})}:demo?{...input,ticketId:demoId,...(op==='demo-third-sync'?{record:demoRecord()}:{})}:op==='config'?input.invite:input;
   const result=await runtime[route[1]][route[2]](payload);
   return response(200,{result});
  }catch{return response(503,{state:'unavailable'})}
 };
}
const handlePersonalHttp=createPersonalHttp();
export {createPersonalHttp,handlePersonalHttp};
