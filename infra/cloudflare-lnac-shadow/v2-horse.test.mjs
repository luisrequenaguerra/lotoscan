import assert from "node:assert/strict";
import {test} from "node:test";
import {decideV2,v2RecurringOrder} from "./dashboard-worker.mjs";
const head="a".repeat(40),next="b".repeat(40);
const start=Date.parse("2026-12-27T14:25:00Z")/1000;
const basis=Object.fromEntries(["code","history","interface","calendar","pending","legacy","http"].map(k=>[k,"c".repeat(40)]));
const horse_basis=Object.fromEntries(["datos/lotoscan/hipica","datos/lotoscan/fuentes_hipicas.json","resultados/hipica-complementaria.json"].map(k=>[k,"d".repeat(40)]));
const t={game:"QUPL",date:"2026-12-27",key:"e".repeat(64)};
const p={schema:1,scope:"v2",mode:"shadow_only",source:head,basis,horse_basis,real_http:0,dispatch:false,generated:start,starts:start,expires:start+93600,step:300,intervals:[],horse_intervals:[{start,end:start+300,lane:"horse",targets:[t],deferred:0}]};
test("horse uses existing recurring gate and no generic time window",()=>{
 const r=decideV2(p,head,start);assert.equal(r.lane,"horse");assert.deepEqual(r.targets,[t]);
 assert.deepEqual(v2RecurringOrder(r,"1",start*1000),{source:head,lane:"horse",keys:[t.key],expires:p.expires});
 assert.equal(v2RecurringOrder(r,"0",start*1000),null);
 assert.equal(decideV2(p,head,start+300).action,"idle");
});
test("unrelated commits survive only with both fingerprints",()=>{
 assert.equal(decideV2(p,next,start,basis,horse_basis).lane,"horse");
 assert.equal(decideV2(p,next,start,basis).action,"idle");
 assert.equal(decideV2(p,next,start,basis,{...horse_basis,"datos/lotoscan/hipica":next}).action,"idle");
});
test("ordinary work retains priority; malformed horse data cannot affect it",()=>{
 const ordinary={...t,game:"LAQU",key:"f".repeat(64)};
 const both={...p,intervals:[{...p.horse_intervals[0],lane:"sports",targets:[ordinary]}]};
 const r=decideV2(both,head,start);assert.equal(r.lane,"sports");assert.equal(r.horseCandidate.lane,"horse");
 const bad={...both,horse_intervals:[{...p.horse_intervals[0],targets:[ordinary]}]};
 assert.equal(decideV2(bad,head,start).horseCandidate,undefined);
 assert.equal(decideV2(bad,head,start).lane,"sports");
});
test("Christmas guard and invalid horse orders",()=>{
 const before=Date.parse("2026-12-22T14:25:00Z")/1000;
 const old={...p,generated:before,starts:before,expires:before+93600,horse_intervals:[{...p.horse_intervals[0],start:before,end:before+300}]};
 assert.equal(decideV2(old,head,before).action,"idle");
 assert.equal(v2RecurringOrder({...decideV2(p,head,start),targets:[{...t,game:"BONO"}]},"1",start*1000),null);
});
