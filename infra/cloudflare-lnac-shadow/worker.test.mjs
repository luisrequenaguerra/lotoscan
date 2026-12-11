import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {decide,inspect} from './worker.mjs';
const starts=1800000000;
const plan={schema:1,mode:'shadow_only',scope:'lnac_extraordinarios',
  generated:starts+10,starts,expires:starts+26*3600,step:300,source:'a'.repeat(40),
  intervals:[{start:starts+300,end:starts+600,reasons:['planner']},
             {start:starts+900,end:starts+1200,reasons:['recover']},
             {start:starts+1500,end:starts+1800,reasons:['unsupported_near','planner']}]};
test('idle, half-open windows, normal and recovery intents',()=>{
  for(const [offset,want] of [[10,'idle'],[299,'idle'],[300,'would_wake'],[599,'would_wake'],
    [600,'idle'],[900,'would_wake'],[1200,'idle'],[1500,'review']]){
    const r=decide(plan,starts+offset);
    assert.equal(r.decision,want);
    assert.equal(r.dispatch,false);
  }
  assert.equal(decide(plan,starts+1500).knownWork,true);
});
test('stale, future, corrupt and wrong-scope plans never silently idle',()=>{
  for(const [p,t] of [[plan,starts+9],[plan,plan.expires],[{...plan,scope:'navidad'},starts+10],
    [{...plan,source:'oops'},starts+10],[{...plan,expires:starts+300},starts+10],
    [{...plan,intervals:[...plan.intervals,{start:starts+300,end:starts+600,reasons:['planner']}]},starts+10],
    [{...plan,intervals:[{start:starts,end:starts+300,reasons:['unknown']}]},starts+10]]){
    assert.equal(decide(p,t).decision,'review');
  }
});
test('read-only HTTP request and no dispatch even when work is due',async()=>{
  let requests=0;
  const r=await inspect({GITHUB_READ_TOKEN:'dummy'},starts+300,async(url,opts)=>{
    requests++;
    assert.match(url,/^https:\/\/api\.github\.com\/repos\/luisrequenaguerra\/lotoscan\/contents\//);
    assert.equal(opts.method,'GET');
    assert.equal(opts.redirect,'error');
    return new Response(JSON.stringify(plan));
  });
  assert.equal(requests,1);
  assert.equal(r.decision,'would_wake');
  assert.equal(r.dispatch,false);
});
test('HTTP errors, network errors, oversized and missing token',async()=>{
  for(const status of [401,403,404,429,500]){
    assert.equal((await inspect({GITHUB_READ_TOKEN:'dummy'},starts+10,async()=>new Response('',{status}))).decision,'review');
  }
  assert.equal((await inspect({GITHUB_READ_TOKEN:'dummy'},starts+10,async()=>{throw Error('offline')})).decision,'review');
  assert.equal((await inspect({GITHUB_READ_TOKEN:'dummy'},starts+10,async()=>new Response('x'.repeat(32769)))).decision,'review');
  assert.equal((await inspect({},starts+10,()=>{throw Error('must not fetch')})).decision,'review');
});
test('Python export from real archived repository state is compatible',()=>{
  const file=process.env.LNAC_SHADOW_SNAPSHOT;
  assert.ok(file,'CI must supply the Python-generated snapshot');
  const snapshot=JSON.parse(readFileSync(file,'utf8'));
  assert.ok(Buffer.byteLength(JSON.stringify(snapshot))<=32768);
  const seen={idle:0,would_wake:0,review:0};
  for(let t=snapshot.generated;t<snapshot.expires;t+=300){
    const r=decide(snapshot,t);
    assert.equal(r.dispatch,false);
    assert.ok(!r.reasons.some(x=>x.startsWith('invalid')||x==='stale_plan'),JSON.stringify(r));
    seen[r.decision]++;
  }
  assert.equal(Object.values(seen).reduce((a,b)=>a+b,0),312);
  console.log('EXTERNAL_SHADOW_OK',JSON.stringify({ticks:seen,bytes:Buffer.byteLength(JSON.stringify(snapshot)),dispatches:0}));
});

test('Python synthetic export: normal, recovery and unknown model alert',()=>{
  const read=key=>JSON.parse(readFileSync(process.env[key],'utf8'));
  const normal=read('LNAC_SHADOW_SYNTHETIC');
  const flagged=read('LNAC_SHADOW_FLAGGED');
  const at=(s,m)=>decide(s,s.starts+m*60);
  assert.equal(at(normal,0).decision,'idle');
  assert.equal(at(normal,60).decision,'would_wake');
  assert.deepEqual(at(normal,210).reasons,['recover']);
  assert.equal(at(flagged,0).decision,'review');
  assert.equal(at(flagged,60).knownWork,true);
  assert.deepEqual(at(flagged,210).reasons,['recover','unsupported_near']);
});
