import assert from 'node:assert/strict';
import {manualId,manualRecord,dateBounds,allowedDate,manualPilotEnabled} from './personal-manual-record.mjs';
import {personalPilotAssets} from './personal-pilot-assets.mjs';
import {createPersonalHttp} from './personal-http.mjs';
import prize from '../../integration/prize-engine.js';
import projection from '../receipt-projection.js';
const date='2026-12-18',bets=[[1,2,3,4,5,6],[9,8,7,6,5,4]],refund=3,r=manualRecord(date,bets,refund);
const engine=prize.createPrizeEngine(),project=projection.createProjection(engine).project;
assert.equal(engine.validate(r.receipt).ready,true);assert.deepEqual(project(r),r);
for(const invalid of [['2026-02-30',bets,0],[date,[[1,1,3,4,5,6],bets[1]],0],[date,[[1,2,3,4,5,50],bets[1]],0],[date,bets,10],[date,[bets[0]],0]])assert.throws(()=>manualRecord(...invalid));
assert.deepEqual(dateBounds(Date.parse('2026-12-17T23:10:00Z')),{min:'2026-12-18',max:'2026-12-25'});
assert.equal(allowedDate('2026-12-17',Date.parse('2026-12-17T23:10:00Z')),false);
const origin='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev',env={LOTOSCAN_ENV:'notifications-staging-v1',PERSONAL_PILOT_PAGE:'1',PERSONAL_KEY_SETUP_PAGE:'0',PUBLICATION_PILOT_MODE:'attested-general-staging',PERSONAL_PILOT_ENABLED:'1',PERSONAL_TICKET_API_ENABLED:'1',PERSONAL_REAL_PILOT_DELIVERY_ENABLED:'1',PERSONAL_MANUAL_PILOT_ENABLED:'1',PERSONAL_MANUAL_DRAW_DATE:'2026-12-18',PERSONAL_DEMO_TICKET_ENABLED:'0',PERSONAL_DEMO_DELIVERY_ENABLED:'0',PERSONAL_TEST_PUSH_ENABLED:'0',PERSONAL_DELIVERY_ENABLED:'1'};
assert.equal(manualPilotEnabled(env),true);
const asset=(p,e=env)=>personalPilotAssets(new Request(origin+'/personal/'+p),e);
const html=await asset('').text();assert.match(html,/manual-app-v2\.js/);assert.match(html,/No necesitas comprar nada/);assert.doesNotMatch(html,/id="demo"/);
assert.equal(asset('manual-app.js',{...env,PERSONAL_MANUAL_PILOT_ENABLED:'0'}),null);
const app=await asset('manual-app.js').text();assert.match(app,/renderManual\(x\)/);assert.match(app,/readOnly=true/);assert.doesNotMatch(app,/demo-third-sync|lotoscan_tickets/);new Function(app.replace(/^import .*;$/gm,''));
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let src=await asset('manual-controller.js').text();
for(const n of ['journal.js','sync.js'])src=src.replace("'./"+n+"'",JSON.stringify(data(await asset(n).text())));
const {createController}=await import(data(src));
const storageMap=new Map([['lotoscan_personal_notifications_journal_v1','old demo retained']]),storage={getItem:k=>storageMap.get(k)??null,setItem:(k,v)=>storageMap.set(k,v)};
const owner={installationId:'a'.repeat(32),token:'b'.repeat(64)};
let enabled=true,lose=true,remote=null,calls=[];
const opts={storage,installationId:owner.installationId,isEnabled:()=>enabled,transport:{
 sync:async input=>{calls.push('sync');remote={state:'pending',revision:input.revision};assert.deepEqual(manualRecord(input.drawDate,input.bets,input.reintegro),r);if(lose)throw Error('lost response');return 'registered'},
 status:async rev=>{calls.push('status');return remote},remove:async rev=>{calls.push('remove');remote={state:'deleted',revision:rev};return 'deleted'}
}};
let ctl=createController(opts);assert.equal(ctl.view(),null);assert.equal(calls.length,0);
assert.equal((await ctl.register(date,bets,refund)).state,'ambiguous');
ctl=createController(opts);lose=false;assert.equal((await ctl.refresh()).state,'confirmed');
assert.equal((await ctl.register(date,bets,refund)).revision,1);assert.deepEqual(calls,['sync','status']);
assert.equal((await ctl.remove()).state,'inactive');assert.equal(remote.revision,2);
assert.equal(storageMap.get('lotoscan_personal_notifications_journal_v1'),'old demo retained');
enabled=false;assert.equal((await ctl.register(date,bets,refund)).state,'disabled');assert.deepEqual(calls,['sync','status','remove']);
const received=[];
const handle=createPersonalHttp(async()=>({tickets:{sync:async input=>{received.push(input);return 'registered'},status:async input=>{received.push(input);return {state:'pending',revision:input.revision}},remove:async input=>{received.push(input);return 'deleted'}}}),()=>Date.parse('2026-12-18T10:00:00Z'));
const call=(p,input,e=env)=>handle(new Request(origin+'/personal/api/'+p,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(input)}),e);
const today=date,input={...owner,revision:1,drawDate:today,bets,reintegro:refund};
assert.equal((await call('manual-sync',input,{...env,PERSONAL_MANUAL_PILOT_ENABLED:'0'})).status,404);
assert.equal((await call('manual-sync',input,{...env,PERSONAL_DEMO_DELIVERY_ENABLED:'1'})).status,404);
assert.equal((await call('sync',{...owner,items:[{ticketId:'other',record:r,revision:1}]})).status,404);
assert.equal((await call('manual-sync',{...input,ticketId:'other'})).status,400);
assert.equal((await call('manual-sync',{...input,bets:[[1,1,2,3,4,5],bets[1]]})).status,400);
assert.equal((await call('manual-sync',{...input,drawDate:'2026-12-19'})).status,400);
assert.equal(received.length,0);
assert.deepEqual(await (await call('manual-sync',input)).json(),{result:'registered'});
assert.deepEqual(received[0],{...owner,ticketId:manualId,revision:1,record:manualRecord(today,bets,refund)});
assert.equal((await call('manual-status',{...owner,revision:1})).status,200);
assert.equal((await call('manual-remove',{...owner,revision:2})).status,200);
assert.ok(received.every(x=>x.ticketId===manualId));
// Exercise the actual served app's button handlers, not just its controller.
const liveStorage=new Map([
 ['lotoscan_pilot_device_v1',JSON.stringify({v:1,...owner,invite:null})],
 ['lotoscan_notification_consent_v1',JSON.stringify({version:1,installationId:owner.installationId,state:'enabled'})]
]);
const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',hidden:false,disabled:false});return nodes.get(id)};
const document={getElementById:node},localStorage={getItem:k=>liveStorage.get(k)??null,setItem:(k,v)=>liveStorage.set(k,v)};
const registration={scope:origin+'/personal/',pushManager:{}},navigator={standalone:true,serviceWorker:{register:async()=>registration,ready:Promise.resolve(registration)}};
const requests=[];let release;
const fetch=async(url,init)=>{
 requests.push({url,body:JSON.parse(init.body)});
 await new Promise(resolve=>{release=resolve});
 return {ok:true,json:async()=>({result:'registered'})};
};
const consentSrc=await asset('consent.js').text(),{createPersonalConsent}=await import(data(consentSrc));
const served=await asset('manual-app-v2.js').text();
assert.match(served,/manual-controller-v2\.js/);
const boot=new Function('document','localStorage','navigator','window','isSecureContext','matchMedia','location','fetch','createPersonalConsent','createController','dateBounds',served.replace(/^import .*;$/gm,''));
boot(document,localStorage,navigator,{PushManager:function(){},Notification:function(){}},true,()=>({matches:true}),{origin},fetch,createPersonalConsent,createController,dateBounds);
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(node('manual-register').disabled,false);
node('manual-bet-1').value='2 5 11 15 20 22';node('manual-bet-2').value='1 3 7 9 24 26';node('manual-refund').value='6';
const click=node('manual-register').onclick();
assert.equal(node('manual-status').textContent,'Registrando…');assert.equal(node('manual-register').disabled,true);
assert.equal(requests.length,1);assert.deepEqual(requests[0].body.bets,[[2,5,11,15,20,22],[1,3,7,9,24,26]]);
release();await click;
assert.equal(node('manual-status').textContent,'Boleto registrado; pendiente de comprobar.');assert.equal(node('manual-register').disabled,false);
await node('manual-register').onclick();assert.equal(requests.length,1);
console.log('Manual pilot UI: actual served click handler, visible busy state, successful registration and no duplicate request verified');
console.log('Manual pilot: real shared engine projection, Madrid dates, input validation, isolated journal, restart, exact id, mode gates and no purchase verified');
