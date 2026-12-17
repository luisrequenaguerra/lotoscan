import test from 'node:test';
import assert from 'node:assert/strict';
import {observeScheduledPublication,schedulePublicationObservation,publicationWindowOpen} from './publication-observation-adapter.mjs';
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
 cursor={...cursor,active:null};assert.deepEqual(await go(b),{state:'candidate',release:b,runId:123,completedAt:run.updated_at,checkpoint:a});assert.equal(rpc,3);assert.equal(http,1);
});
test('malformed or unavailable RPC fails closed without network or dispatch',async()=>{
 const fetcher=async()=>{throw Error('must not fetch')};
 for(const fn of [undefined,async()=>({state:'disabled'}),async()=>({state:'ready',checkpoint:a,active:a}),async()=>{throw Error('down')}]) {
  const env={NOTIFICATIONS_PUBLICATION_OBSERVE_ENABLED:'1',NOTIFICATIONS_RECOVERY:{observePublication:fn}};
  assert.equal((await observeScheduledPublication(event,env,b,{nowMs:()=>now,fetcher})).state,'review');
 }
});

test('observation pilot reuses waitUntil and ends automatically, no work outside its window',async()=>{
 const slot=Date.parse('2026-12-17T19:00:00Z'),event={cron:'*/5 * * * *',scheduledTime:slot},reports=[],tasks=[];
 let reads=0;
 const env={NOTIFICATIONS_PUBLICATION_OBSERVE_ENABLED:'1',NOTIFICATIONS_RECOVERY:{observePublication:async t=>{reads++;assert.equal(t,slot);return {state:'ready',checkpoint:a,active:null}}}};
 const ctx={waitUntil:p=>tasks.push(p)},opts={nowMs:()=>slot+1000,report:r=>reports.push(r),fetcher:async()=>{throw Error('must not fetch')}};
 assert.equal(schedulePublicationObservation(event,env,ctx,a,{...opts,nowMs:()=>Date.parse('2026-12-17T23:00:00Z')}),false);
 assert.equal(schedulePublicationObservation(event,{...env,NOTIFICATIONS_PUBLICATION_OBSERVE_ENABLED:'0'},ctx,a,opts),false);
 assert.equal(schedulePublicationObservation({...event,scheduledTime:slot-300000},env,ctx,a,opts),false);
 assert.equal(publicationWindowOpen(slot-1),false);
 assert.equal(publicationWindowOpen(slot),true);
 assert.equal(publicationWindowOpen(Date.parse('2026-12-17T23:00:00Z')),false);
 assert.equal(reads,0);
 assert.equal(schedulePublicationObservation(event,env,ctx,a,opts),true);
 await Promise.all(tasks);assert.equal(reads,1);assert.deepEqual(reports,[{state:'idle'}]);
});

test('manual pilot only within registration, evening and next morning windows',()=>{
 for(const [start,end] of [['2026-12-18T07:00:00Z','2026-12-18T12:00:00Z'],['2026-12-18T19:00:00Z','2026-12-18T23:00:00Z'],['2026-12-19T07:00:00Z','2026-12-19T12:00:00Z']]){
  assert.equal(publicationWindowOpen(Date.parse(start)-1),false);
  assert.equal(publicationWindowOpen(Date.parse(start)),true);
  assert.equal(publicationWindowOpen(Date.parse(end)-1),true);
  assert.equal(publicationWindowOpen(Date.parse(end)),false);
 }
});
