import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import worker,{decide,synchronizedDecision,readSynchronized} from "./dashboard-worker.mjs";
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
  const mock=()=>async(url,opts)=>{
    assert.equal(opts.method,"GET");
    assert.equal(opts.redirect,"error");
    return new Response(JSON.stringify(url.includes("/contents/")?p:{ref:"refs/heads/main",object:{type:"commit",sha:p.source}}));
  };
  assert.deepEqual(await readSynchronized(mock(),"dummy",t),await originalRead(mock(),"dummy",t));
  assert.equal((await readSynchronized(()=>{throw Error("must not fetch");},null,t)).reason,"missing_read_token");
  assert.equal((await worker.fetch()).status,404);
});
