import test from 'node:test';
import assert from 'node:assert/strict';
import {observeScheduledPublication} from './publication-observation-adapter.mjs';
const slot=1800000000000,now=slot+1000,a='a'.repeat(40),b='b'.repeat(40),event={cron:'*/5 * * * *',scheduledTime:slot},repo={full_name:'luisrequenaguerra/lotoscan'};
const run={path:'dynamic/pages/pages-build-deployment',event:'dynamic',status:'completed',conclusion:'success',head_branch:'main',head_sha:b,repository:repo,head_repository:repo,id:123,updated_at:new Date(slot-10000).toISOString().replace('.000Z','Z')};
test('same canonical recovery slot and existing head: zero external requests if unchanged or active',async()=>{
 let rpc=0,http=0;let cursor={state:'ready',checkpoint:a,active:null};
 const env={NOTIFICATIONS_PUBLICATION_OBSERVE_ENABLED:'1',GITHUB_READ_TOKEN:'test-only',NOTIFICATIONS_RECOVERY:{observePublication:async t=>{rpc++;assert.equal(t,slot);return cursor}}};
 const fetcher=async()=>{http++;return Response.json({workflow_runs:[run]})};
 const go=(head=a,e=env,ev=event)=>observeScheduledPublication(ev,e,head,{nowMs:()=>now,fetcher});
 assert.deepEqual(await go(a,{...env,NOTIFICATIONS_PUBLICATION_OBSERVE_ENABLED:'0'}),{state:'disabled'});
 assert.deepEqual(await go(a,env,{...event,scheduledTime:slot-300000}),{state:'skip'});
 assert.deepEqual(await go('bad'),{state:'review',reason:'invalid_head'});
 assert.equal(rpc,0);assert.equal(http,0);
 assert.deepEqual(await go(),{state:'idle'});assert.equal(rpc,1);assert.equal(http,0);
 cursor={...cursor,active:b};assert.deepEqual(await go(b),{state:'busy'});assert.equal(rpc,2);assert.equal(http,0);
 cursor={...cursor,active:null};assert.deepEqual(await go(b),{state:'candidate',release:b,runId:123,completedAt:run.updated_at});assert.equal(rpc,3);assert.equal(http,1);
});
test('malformed or unavailable RPC fails closed without network or dispatch',async()=>{
 const fetcher=async()=>{throw Error('must not fetch')};
 for(const fn of [undefined,async()=>({state:'disabled'}),async()=>({state:'ready',checkpoint:a,active:a}),async()=>{throw Error('down')}]) {
  const env={NOTIFICATIONS_PUBLICATION_OBSERVE_ENABLED:'1',NOTIFICATIONS_RECOVERY:{observePublication:fn}};
  assert.equal((await observeScheduledPublication(event,env,b,{nowMs:()=>now,fetcher})).state,'review');
 }
});
