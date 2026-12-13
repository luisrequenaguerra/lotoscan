import {createLabHttp} from './lab-http.mjs';
async function httpTests(createLabHttp){
 let count=0,calls=0;
 const check=x=>{if(!x)throw Error('http '+(count+1));count++};
 const secret='a'.repeat(64),origin='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev';
 const env={LOTOSCAN_ENV:'notifications-staging-v1',STAGING_SECRET:secret,NOTIFICATIONS_DB:{}};
 const handler=createLabHttp({makeTrial:async()=>{calls++;return Object.fromEntries(['setup','deliver','deliverGrouped','clear','config','enroll'].map(k=>[k,async()=>({status:200,body:{ok:true,action:k}})]))},assets:{'/lab/':{body:'lab',type:'text/html'}},emptyBody:async b=>!!b});
 const req={method:'POST',path:'/internal/lab-setup',hasQuery:false,authorization:'Bearer '+secret,body:null};
 check((await handler.handle(req,env)).body.action==='setup');
 check((await handler.handle({...req,path:'/internal/lab-send'},env)).body.action==='deliver');
 check((await handler.handle({...req,path:'/internal/lab-clear'},env)).body.action==='clear');
 for(const bad of [{...req,authorization:null},{...req,authorization:'Bearer '+'b'.repeat(64)},{...req,body:{}},{...req,hasQuery:true},{...req,method:'GET'}])check((await handler.handle(bad,env)).status>=400);
 check(calls===3);
 check((await handler.handle({...req,path:'/internal/lab-send-grouped'},env)).body.action==='deliverGrouped');
 check((await handler.handle({...req,path:'/internal/lab-send-grouped',authorization:null},env)).status===401);
 check((await handler.handle({...req,path:'/internal/smoke'},env))===null);
 check((await handler.handle({...req,path:'/lab/',method:'GET'},env)).body==='lab');
 const client={...req,path:'/lab/api/config',authorization:null,origin,urlOrigin:origin,contentType:'application/json',readJson:async()=>({invite:'1'.repeat(32)})};
 check((await handler.handle(client,env)).body.action==='config');
 check((await handler.handle({...client,path:'/lab/api/enroll',readJson:async()=>({invite:'1'.repeat(32),subscription:{}})},env)).body.action==='enroll');
 for(const bad of [{...client,origin:'https://evil.invalid'},{...client,origin:null},{...client,contentType:'text/plain'},{...client,readJson:async()=>({invite:'1'.repeat(32),secret:'x'})},{...client,readJson:async()=>{throw Error()}},{...client,readJson:async()=>({invite:'bad'})}])check((await handler.handle(bad,env)).status>=400);
 check(calls===6);
 check((await handler.handle(req,{...env,LOTOSCAN_ENV:'production'})).status===503);
 return count;
}
console.log('Lab HTTP assertions: '+await httpTests(createLabHttp));
