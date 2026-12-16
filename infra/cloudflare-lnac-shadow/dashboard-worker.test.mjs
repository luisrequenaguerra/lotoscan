import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import worker,{decide,synchronizedDecision,readSynchronized,simulateDecisions} from "./dashboard-worker.mjs";
import {decide as originalDecide} from "./worker.mjs";
import {synchronizedDecision as originalSync,readSynchronized as originalRead} from "./sync.mjs";
const snapshots=["LNAC_SHADOW_SNAPSHOT","LNAC_SHADOW_SYNTHETIC","LNAC_SHADOW_FLAGGED"].map(k=>JSON.parse(readFileSync(process.env[k],"utf8")));
test("single-file dashboard bundle matches tested modules at every five-minute tick",()=>{
  for(const p of snapshots){
    for(let t=p.generated;t<p.expires;t+=300){
      assert.deepEqual(decide(p,t),originalDecide(p,t));
      assert.deepEqual(synchronizedDecision(p,p.source,t),originalSync(p,p.source,t));
      assert.deepEqual(synchronizedDecision(p,"0".repeat(40),t),originalSync(p,"0".repeat(40),t));
    }
  }
});
test("dashboard bundle is read-only and HTTP endpoint returns 404",async()=>{
  const p=snapshots[1],t=p.starts+3600;
  // The deployed bundle explicitly refuses redirects; the legacy shadow module uses Fetch redirect:error.
  const mock=redirectPolicy=>async(url,opts)=>{
    assert.equal(opts.method,"GET");
    assert.equal(opts.redirect,redirectPolicy);
    return new Response(JSON.stringify(url.includes("/contents/")?p:{ref:"refs/heads/main",object:{type:"commit",sha:p.source}}));
  };
  const actual=await readSynchronized(mock("manual"),"dummy",t);
  const expected=await originalRead(mock("error"),"dummy",t);
  assert.equal(actual.action,"candidate");
  assert.equal(expected.action,"candidate");
  assert.deepEqual(actual,expected);
  assert.equal((await readSynchronized(()=>{throw Error("must not fetch");},null,t)).reason,"missing_read_token");
  assert.equal((await worker.fetch()).status,404);
});

test("manual redirect is rejected without following or leaking credentials",async()=>{
  let calls=0;
  const result=await readSynchronized(async(url,opts)=>{
    calls++;
    assert.equal(opts.redirect,"manual");
    return new Response(null,{status:302,headers:{Location:"https://example.invalid/"}});
  },"dummy",snapshots[0].generated);
  assert.equal(calls,1);
  assert.equal(result.dispatch,false);
  assert.equal(result.reason,"sync_unavailable");
  assert.deepEqual(result.diagnostic,{stage:"plan",phase:"response",kind:"redirect_refused",httpStatus:302});
});

test("isolated simulation checks all nine decision paths without dispatch",async()=>{
  const r=await simulateDecisions();
  assert.equal(r.total,9);
  assert.equal(r.passed,9,JSON.stringify(r.checks));
  assert.equal(r.externalRequests,0);
  assert.equal(r.dispatch,false);
});

test("validated head is offered once, diagnostic exception cannot alter planning",async()=>{
 const p=snapshots[1],t=p.starts+3600,heads=[];
 const mock=async(url,opts)=>new Response(JSON.stringify(url.includes("/contents/")?p:{ref:"refs/heads/main",object:{type:"commit",sha:p.source}}));
 const baseline=await readSynchronized(mock,"dummy",t);
 assert.deepEqual(await readSynchronized(mock,"dummy",t,"lnac",h=>{heads.push(h);throw Error("diagnostic failure")}),baseline);
 assert.deepEqual(heads,[p.source]);
});
