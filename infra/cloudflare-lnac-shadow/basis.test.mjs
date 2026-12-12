import assert from "node:assert/strict";
import {test} from "node:test";
import {readSynchronized,synchronizedDecision,simulateDecisions} from "./dashboard-worker.mjs";
const head="a".repeat(40),old="b".repeat(40),start=1800000000;
const ids={data:"c".repeat(40),app:"d".repeat(40),results:"e".repeat(40),state:"1".repeat(40),history:"2".repeat(40),code:"3".repeat(40)};
const basis={state:ids.state,history:ids.history,code:ids.code};
const p={schema:1,mode:"shadow_only",scope:"lnac_extraordinarios",generated:start,starts:start,expires:start+26*3600,step:300,source:old,basis,intervals:[]};
const entry=(path,sha)=>({path,sha,type:"tree",mode:"040000"});
function mock(plan,change,broken){
  const calls=[];
  const fetcher=async(url,opts)=>{
    calls.push(url);assert.equal(opts.method,"GET");assert.equal(opts.redirect,"manual");
    let d;
    if(url.includes("/contents/"))d=plan;
    else if(url.endsWith("/git/ref/heads/main"))d={ref:"refs/heads/main",object:{type:"commit",sha:head}};
    else{
      const k=url.split("/").pop();
      const trees={[head]:[entry("datos",ids.data),entry("resultados",ids.results),entry("scripts",change==="code"?"4".repeat(40):ids.code)],
      [ids.data]:[entry("lotoscan",ids.app)],
      [ids.app]:[entry("lnac",change==="state"?"4".repeat(40):ids.state)],
      [ids.results]:[entry("lnac",change==="history"?"4".repeat(40):ids.history)]};
      d={truncated:broken===k,tree:trees[k]};
    }
    return new Response(JSON.stringify(d));
  };return {fetcher,calls};
}
test("unchanged basis permits idle across irrelevant main commit",async()=>{
  const m=mock(p);const r=await readSynchronized(m.fetcher,"dummy",start);
  assert.equal(r.action,"idle");assert.equal(r.observedSource,head);assert.equal(m.calls.length,6);
});
test("candidate uses fresh main commit while retaining observed intent",async()=>{
  const q={...p,intervals:[{start,end:start+300,reasons:["planner"],keys:["5".repeat(64)]}]};
  const m=mock(q);const r=await readSynchronized(m.fetcher,"dummy",start);
  assert.equal(r.action,"candidate");assert.equal(r.source,head);assert.equal(r.base.source,old);assert.equal(r.dispatch,false);
});
test("all relevant changes fail closed",async()=>{
  for(const field of ["state","history","code"]){
    const m=mock(p,field);assert.equal((await readSynchronized(m.fetcher,"dummy",start)).reason,"source_changed");
  }
});
test("legacy snapshot exact match works, mismatch does not",async()=>{
  const q={...p};delete q.basis;
  assert.equal(synchronizedDecision(q,old,start).action,"idle");
  const m=mock(q);assert.equal((await readSynchronized(m.fetcher,"dummy",start)).reason,"source_changed");assert.equal(m.calls.length,2);
});
test("truncated tree and stale matching plan rejected",async()=>{
  const m=mock(p,null,ids.app);assert.equal((await readSynchronized(m.fetcher,"dummy",start)).reason,"sync_unavailable");
  assert.equal(synchronizedDecision(p,head,p.expires,basis).action,"review");
});
test("exact match needs two calls only",async()=>{
  const m=mock({...p,source:head});assert.equal((await readSynchronized(m.fetcher,"dummy",start)).action,"idle");assert.equal(m.calls.length,2);
});
test("original nine scenarios remain correct",async()=>assert.equal((await simulateDecisions()).passed,9));
