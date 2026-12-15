import test from 'node:test';
import assert from 'node:assert/strict';
import {observePublication,decidePublishedRelease} from './publication-observer.mjs';
const a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40),now=Date.parse('2026-12-15T21:40:00Z'),repo={full_name:'luisrequenaguerra/lotoscan'};
const run={path:'dynamic/pages/pages-build-deployment',event:'dynamic',status:'completed',conclusion:'success',head_branch:'main',head_sha:b,repository:repo,head_repository:repo,id:49653294135,updated_at:'2026-12-15T21:36:50Z'};
let calls=0;
const fetcher=async(url,init)=>{calls++;assert.equal(url,'https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/runs?branch=main&event=dynamic&status=success&per_page=10');assert.equal(init.method,'GET');assert.equal(init.redirect,'manual');assert.equal(init.headers.Authorization,'Bearer read-only-test');return Response.json({workflow_runs:[{path:'.github/workflows/other.yml'},run]})};
const args={enabled:'1',head:c,checkpoint:a,active:null,token:'read-only-test',now,fetcher};
test('disabled, unchanged head, active publication and invalid state require no network',async()=>{
 calls=0;
 for(const [patch,state] of [[{enabled:'0'},'disabled'],[{head:a},'idle'],[{active:b},'busy'],[{checkpoint:'bad'},'review'],[{token:''},'review']])assert.equal((await observePublication({...args,...patch})).state,state);
 assert.equal(calls,0);
});
test('successful published release, not unbuilt head, and no caller-supplied URLs',async()=>{
 calls=0;assert.deepEqual(await observePublication(args),{state:'candidate',release:b,runId:run.id,completedAt:run.updated_at});assert.equal(calls,1);
 assert.deepEqual(await observePublication({...args,checkpoint:b}),{state:'idle'});assert.equal(calls,2);
});
test('rejects invalid evidence without falling back to older builds',()=>{
 for(const patch of [{conclusion:'cancelled'},{status:'in_progress'},{event:'push'},{head_branch:'feature'},{head_repository:{full_name:'other/repo'}},{head_sha:'invalid'},{id:0},{updated_at:'2026-12-15T21:42:00Z'},{updated_at:'2026-02-31T12:00:00Z'}]){
  assert.deepEqual(decidePublishedRelease([{...run,...patch},run],{checkpoint:a,now}),{state:'review',reason:'invalid_deployment'});
 }
 assert.equal(decidePublishedRelease([],{checkpoint:a,now}).state,'review');
 assert.equal(decidePublishedRelease(Array(11).fill(run),{checkpoint:a,now}).state,'review');
});
test('one bounded lookup; HTTP errors, malformed data and oversized responses fail closed',async()=>{
 for(const status of [403,429,503]){
  let count=0;const r=await observePublication({...args,fetcher:async()=>{count++;return new Response('no',{status})}});
  assert.equal(count,1);assert.deepEqual(r,{state:'review',reason:'deployment_http',httpStatus:status});
 }
 for(const make of [()=>new Response('not json'),()=>new Response('x'.repeat(262145)),()=>{throw Error('network')}])assert.equal((await observePublication({...args,fetcher:async()=>make()})).state,'review');
});
