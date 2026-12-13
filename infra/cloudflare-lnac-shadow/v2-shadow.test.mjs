import assert from "node:assert/strict";
import {test} from "node:test";
import {decideV2,readV2Synchronized,recurringOrder,pilotIntent} from "./dashboard-worker.mjs";
const head="a".repeat(40),old="b".repeat(40),start=1800000000;
const ids=Object.fromEntries(["code","history","interface","calendar","pending","legacy","http","data","app","results","control"].map((k,i)=>[k,(i+1).toString(16).repeat(40)]));
const basis=Object.fromEntries(["code","history","interface","calendar","pending","legacy","http"].map(k=>[k,ids[k]]));
const target={game:"BONO",date:"2026-12-13",key:"f".repeat(64)};
const p={schema:1,mode:"shadow_only",scope:"v2",generated:start,starts:start,expires:start+26*3600,step:300,source:old,basis,real_http:0,dispatch:false,intervals:[{start:start+300,end:start+600,lane:"general",targets:[target],deferred:0}]};
function mock(plan,changed,broken){
  const calls=[];
  const e=(path,sha,type="tree")=>({path,sha,type,mode:type==="tree"?"040000":"100644"});
  const id=k=>changed===k?"f".repeat(40):ids[k];
  const fetcher=async(url,opt)=>{
    calls.push(url);assert.equal(opt.method,"GET");assert.equal(opt.redirect,"manual");
    let d;
    if(url.endsWith("/contents/plan.json?ref=lotoscan-plan-v2-sombra"))d=plan;
    else if(url.endsWith("/git/ref/heads/main"))d={ref:"refs/heads/main",object:{type:"commit",sha:head}};
    else{
      const k=url.split("/").pop();
      const trees={[head]:[e("datos",ids.data),e("resultados",ids.results),e("scripts",id("code"))],
      [ids.data]:[e("lotoscan",ids.app)],
      [ids.app]:[e("historico_oficial",id("history")),e("calendario_variable.json",id("calendar"),"blob"),e("sondeo_pendientes_v2.json",id("pending"),"blob"),e("sondeo_pendientes.json",id("legacy"),"blob"),e("control_http",ids.control)],
      [ids.results]:[e("selae-interfaz.json",id("interface"),"blob")],
      [ids.control]:[e("estado.json",id("http"),"blob")]};
      d={truncated:broken===k,tree:trees[k]};
    }
    return new Response(JSON.stringify(d));
  };return {fetcher,calls};
}
test("idle, candidate, interval end, no production dispatch from V2",()=>{
  assert.equal(decideV2(p,old,start).action,"idle");
  const r=decideV2(p,old,start+300);
  assert.equal(r.action,"candidate");assert.deepEqual(r.targets,[target]);assert.equal(r.dispatch,false);
  assert.equal(recurringOrder(r,"1"),null);assert.equal(pilotIntent(r,Date.parse("2026-12-13T09:05:00Z")),null);
  assert.equal(decideV2(p,old,start+600).action,"idle");
});
test("exact match requires only two GETs",async()=>{
  const m=mock({...p,source:head});assert.equal((await readV2Synchronized(m.fetcher,"fake",start+300)).action,"candidate");assert.equal(m.calls.length,2);
});
test("same basis tolerates unrelated commits, all seven changes fail closed",async()=>{
  const m=mock(p);const r=await readV2Synchronized(m.fetcher,"fake",start+300);
  assert.equal(r.action,"candidate");assert.equal(r.source,head);assert.equal(r.observedSource,old);assert.equal(m.calls.length,7);
  for(const k of Object.keys(basis)){
    const c=mock(p,k);assert.equal((await readV2Synchronized(c.fetcher,"fake",start+300)).reason,"source_changed");
  }
});
test("invalid game/date, duplicate, lane or oversized targets are rejected",()=>{
  for(const t of [{...target,game:"X"},{...target,date:"2026-02-30"},{...target,key:"bad"}]){
    assert.equal(decideV2({...p,intervals:[{...p.intervals[0],targets:[t]}]},old,start+300).reason,"invalid_target");
  }
  for(const i of [{...p.intervals[0],targets:[target,target]},{...p.intervals[0],lane:"sports"},{...p.intervals[0],targets:Array(10).fill(target)}]){
    assert.equal(decideV2({...p,intervals:[i]},old,start+300).action,"review");
  }
});
test("stale, invalid scope, malformed future interval, truncated tree and network error",async()=>{
  assert.equal(decideV2(p,old,p.expires).reason,"stale_plan");
  assert.equal(decideV2({...p,dispatch:true},old,start).reason,"invalid_plan");
  assert.equal(decideV2({...p,intervals:[...p.intervals,{...p.intervals[0],start:start+600,end:start+900,targets:[]}]},old,start).reason,"invalid_interval");
  const m=mock(p,null,ids.app);assert.equal((await readV2Synchronized(m.fetcher,"fake",start)).reason,"sync_unavailable");
  assert.equal((await readV2Synchronized(async()=>{throw Error("offline")},"fake",start)).reason,"sync_unavailable");
});
test("actual production snapshot accepts all projected slots and remains non-dispatching",async()=>{
  const fs=await import("node:fs/promises");
  const actual=JSON.parse(await fs.readFile(new URL("./v2-real-fixture.json",import.meta.url),"utf8"));
  for(let t=actual.generated;t<actual.expires;t+=300){
    const r=decideV2(actual,actual.source,t);
    assert.notEqual(r.action,"review");assert.equal(r.dispatch,false);
    assert.equal(recurringOrder(r,"1"),null);
  }
});
