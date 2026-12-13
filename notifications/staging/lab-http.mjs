function createLabHttp({makeTrial,assets,emptyBody}){
 const adminPaths={'/internal/lab-setup':'setup','/internal/lab-send':'deliver','/internal/lab-send-grouped':'deliverGrouped','/internal/lab-clear':'clear'};
 const clientPaths={'/lab/api/config':'config','/lab/api/enroll':'enroll'};
 const secretOk=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 function auth(header,secret){if(!secretOk(secret)||typeof header!=='string'||!header.startsWith('Bearer ')||!secretOk(header.slice(7)))return false;let d=0;for(let i=0;i<64;i++)d|=secret.charCodeAt(i)^header.charCodeAt(i+7);return d===0}
 const response=(status,body,type='application/json')=>({status,body,type});
 const err=(status,error)=>response(status,{ok:false,error});
 async function handle(req,env){
  const admin=Object.hasOwn(adminPaths,req.path),client=Object.hasOwn(clientPaths,req.path),asset=Object.hasOwn(assets,req.path);
  if(!admin&&!client&&!asset)return null;
  if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||!secretOk(env.STAGING_SECRET)||!env.NOTIFICATIONS_DB)return err(503,'unavailable');
  if(req.hasQuery)return err(404,'not_found');
  if(asset)return req.method==='GET'?response(200,assets[req.path].body,assets[req.path].type):err(405,'method_not_allowed');
  if(req.method!=='POST')return err(405,'method_not_allowed');
  if(admin){
   if(!auth(req.authorization,env.STAGING_SECRET))return err(401,'unauthorized');
   try{if(await emptyBody(req.body))return err(400,'body_not_empty');const trial=await makeTrial(env);const out=await trial[adminPaths[req.path]]();return response(out.status,out.body)}
   catch{return err(500,'lab_failed')}
  }
  // No CORS. The browser must send requests from the installed lab's origin.
  if(req.origin!==req.urlOrigin||req.urlOrigin!=='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev'||req.contentType!=='application/json')return err(403,'origin_rejected');
  let data;
  try{data=await req.readJson()}catch{return err(400,'invalid_body')}
  if(!data||typeof data!=='object'||Array.isArray(data)||typeof data.invite!=='string'||!/^[a-f0-9]{32}$/.test(data.invite))return err(400,'invalid_body');
  const expected=clientPaths[req.path]==='config'?'invite':'invite,subscription';
  if(Object.keys(data).sort().join(',')!==expected)return err(400,'invalid_body');
  try{const trial=await makeTrial(env);const out=await trial[clientPaths[req.path]](data.invite,data.subscription);return response(out.status,out.body)}
  catch{return err(500,'lab_failed')}
 }
 return {handle};
}
async function readJsonBounded(body){
 if(!body)throw Error('missing body');
 const reader=body.getReader(),out=new Uint8Array(4096);
 let n=0;
 try{for(let i=0;i<64;i++){
  const {done,value}=await reader.read();
  if(done)return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(out.slice(0,n)));
  if(!(value instanceof Uint8Array)||n+value.length>out.length)throw Error('body too large');
  out.set(value,n);n+=value.length;
 }throw Error('too many chunks')}finally{try{reader.releaseLock()}catch{}}
}
export {createLabHttp,readJsonBounded};
