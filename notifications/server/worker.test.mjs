import assert from 'node:assert/strict';
import worker,{createWorker} from './worker.mjs';
const api='https://notifications.example.test',app='https://luisrequenaguerra.github.io';
let runtimes=0,publisher=0,config=0;
const w=createWorker({makeRuntime:async()=>{runtimes++;return {enrollment:{config:async()=>{config++;return {state:'unavailable'}},renew:async input=>{assert.equal(input.installationId,'a'.repeat(32));return {state:'current',expiresAt:2000000000}}}}},makePublisher:({apiOrigin})=>{assert.equal(apiOrigin,api);publisher++;return async()=>new Response('publisher',{status:200})}});
const base={LOTOSCAN_ENV:'notifications-production-v1',NOTIFICATIONS_API_ORIGIN:api};
const enabled={...base,NOTIFICATIONS_API_ENABLED:'1',NOTIFICATIONS_ENROLLMENT_ENABLED:'1',NOTIFICATIONS_PUBLICATION_ENABLED:'1'};
const req=(path,origin=api,headers={})=>new Request(origin+path,{method:'POST',headers:{Origin:app,'Content-Type':'application/json',...headers},body:JSON.stringify({invite:'a'.repeat(32)})});
assert.equal((await worker.fetch(req('/v1/notifications/config'),{})).status,404);
assert.equal((await w.fetch(req('/v1/notifications/config'),base)).status,404);
assert.equal((await w.fetch(req('/internal/publication-v1'),base)).status,404);
assert.equal((await w.fetch(req('/v1/notifications/config','https://other.example.test'),enabled)).status,404);
assert.equal((await w.fetch(req('/v1/notifications/config'),{...enabled,LOTOSCAN_ENV:'notifications-staging-v1'})).status,404);
assert.equal((await w.fetch(req('/v1/notifications/config'),{...enabled,NOTIFICATIONS_API_ORIGIN:'https://staging.example.test'})).status,404);
assert.equal((await w.fetch(req('/personal/api/config'),enabled)).status,404);
assert.equal((await w.fetch(req('/internal/test-push'),enabled)).status,404);
assert.equal((await w.fetch(req('/v1/notifications/config?invite=secret'),enabled)).status,404);
assert.equal((await w.fetch(req('/v1/notifications/config',api,{Origin:'https://other.example.test'}),enabled)).status,403);
assert.equal(runtimes,0);assert.equal(publisher,0);
assert.deepEqual(await (await w.fetch(req('/v1/notifications/config'),enabled)).json(),{result:{state:'unavailable'}});
assert.equal(runtimes,1);assert.equal(config,1);
assert.equal((await w.fetch(req('/internal/publication-v1'),enabled)).status,200);assert.equal(publisher,1);
const renewRequest=()=>new Request(api+'/v1/notifications/renew',{method:'POST',headers:{Origin:app,'Content-Type':'application/json'},body:JSON.stringify({installationId:'a'.repeat(32),token:'b'.repeat(64),subscription:{}})});
assert.equal((await w.fetch(renewRequest(),enabled)).status,404);
assert.deepEqual(await (await w.fetch(renewRequest(),{...enabled,NOTIFICATIONS_ENROLLMENT_ENABLED:'0',NOTIFICATIONS_TICKETS_ENABLED:'1'})).json(),{result:{state:'current',expiresAt:2000000000}});
const cloud='https://lotoscan-web-preview.luis-requena-guerra.workers.dev';
const preflight=origin=>new Request(api+'/v1/notifications/config',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type'}});
for(const origin of [app,cloud]){
 const pre=await w.fetch(preflight(origin),enabled);
 assert.equal(pre.status,204);assert.equal(pre.headers.get('Access-Control-Allow-Origin'),origin);assert.match(pre.headers.get('Vary'),/Origin/);
 const post=await w.fetch(req('/v1/notifications/config',api,{Origin:origin}),enabled);
 assert.equal(post.status,200);assert.equal(post.headers.get('Access-Control-Allow-Origin'),origin);
 assert.deepEqual(await post.json(),{result:{state:'unavailable'}});
}
const beforeRejected=runtimes;
for(const origin of [cloud+'.evil.test','https://other.luis-requena-guerra.workers.dev','https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev','null']){
 const bad=await w.fetch(preflight(origin),enabled);assert.equal(bad.status,403);assert.equal(bad.headers.get('Access-Control-Allow-Origin'),null);
 assert.equal((await w.fetch(req('/v1/notifications/config',api,{Origin:origin}),enabled)).status,403);
}
assert.equal(runtimes,beforeRejected);
assert.equal((await w.fetch(preflight(cloud),{...enabled,NOTIFICATIONS_ENROLLMENT_ENABLED:'0'})).status,404);
const testReq=()=>new Request(api+'/v1/notifications/test',{method:'POST',headers:{Origin:app,'Content-Type':'application/json'},body:JSON.stringify({installationId:'a'.repeat(32),token:'b'.repeat(64),subscription:{}})});
assert.equal((await w.fetch(testReq(),enabled)).status,404);
assert.equal((await w.fetch(testReq(),{...enabled,NOTIFICATIONS_TEST_ENABLED:'1'})).status,404);
assert.equal(typeof worker.scheduled,'undefined');
console.log('Production Worker: closed by default, fixed origin, isolated public and signed publisher routes, no test routes or independent cron passed');
