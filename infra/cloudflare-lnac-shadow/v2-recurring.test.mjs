import assert from "node:assert/strict";
import {test} from "node:test";
import {v2RecurringOrder,executeV2Recurring} from "./dashboard-worker.mjs";
const source="a".repeat(40),key="b".repeat(64),other="c".repeat(64),next="d".repeat(64);
const start=Date.parse("2026-12-13T21:40:00Z");
const base={scope:"v2",action:"candidate",dispatch:false,source,lane:"general",generated:start/1000-7200,expires:start/1000+26*3600,targets:[{game:"BONO",date:"2026-12-13",key}]};
function store(){
 const keys=new Map();let meta;
 return {keys,get meta(){return meta;},sql:{exec(q,...a){
  if(q.startsWith("CREATE"))return {};
  if(q.startsWith("SELECT day"))return {toArray:()=>meta?[meta]:[]};
  if(q.startsWith("SELECT id"))return {toArray:()=>keys.has(a[0])?[{id:a[0]}]:[]};
  if(q.startsWith("DELETE")){for(const [k,v] of keys)if(v<a[0])keys.delete(k);return {};}
  if(q.startsWith("INSERT INTO v2_recurring_keys")){assert(!keys.has(a[0]));keys.set(a[0],a[1]);return {};}
  if(q.startsWith("INSERT OR REPLACE")){meta={day:a[0],count:a[1],last:a[2],state:a[3]};return {};}
  if(q.startsWith("UPDATE")){meta.state=a[0];return {};}
  throw Error("unexpected SQL");
 }},transactionSync:f=>f(),sync:async()=>{}};
}
const order=(r=base,t=start)=>v2RecurringOrder(r,"1",t);
test("disabled, idle, stale, malformed, sports lane separation",()=>{
 assert.equal(v2RecurringOrder(base,"0",start),null);
 assert.equal(order({...base,action:"idle"}),null);
 assert.equal(order({...base,expires:start/1000}),null);
 assert.equal(order({...base,targets:[base.targets[0],base.targets[0]]}),null);
 assert.equal(order({...base,lane:"sports"}),null);
 assert.ok(order({...base,lane:"sports",targets:[{game:"LAQU",date:"2026-12-13",key}]}));
});
test("provisional Bonoloto 21:50 Madrid floor winter and summer, older draws unaffected",()=>{
 const early=Date.parse("2026-12-13T20:40:00Z");
 const late=Date.parse("2026-12-13T20:50:00Z");
 assert.equal(order(base,early),null);
 assert.ok(order(base,late));
 assert.ok(order({...base,targets:[{...base.targets[0],date:"2026-12-12"}]},early));
 assert.deepEqual(order({...base,targets:[...base.targets,{game:"ELGR",date:"2026-12-13",key:other}]},early).keys,[other]);
 const summer=Date.parse("2026-07-12T19:40:00Z"),s={...base,generated:summer/1000-7200,expires:summer/1000+26*3600,targets:[{game:"BONO",date:"2026-07-12",key}]};
 assert.equal(order(s,summer),null);assert.ok(order(s,summer+600000));
});
test("durable dedupe, cooldown, changed attempt allows retry, only unseen keys dispatched",async()=>{
 const s=store();let calls=[];
 const send=async(url,opt)=>{
   assert.equal(s.meta.state,"reserved");assert.equal(opt.method,"POST");assert.equal(opt.redirect,"manual");
   assert.equal(url,"https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/workflows/sondeo-nocturno-selectivo.yml/dispatches");
   const b=JSON.parse(opt.body);assert.equal(b.ref,"main");assert.equal(b.inputs.forzar,false);
   calls.push(JSON.parse(b.inputs.cloudflare_keys));
   return new Response(null,{status:204});
 };
 const run=(r,t,recheck=r)=>executeV2Recurring(s,"fake",order(r,t),"1",()=>t,send,async()=>recheck);
 assert.equal((await run(base,start,{...base,source:other.slice(0,40)})).state,"changed_before_reservation");
 assert.equal(calls.length,0);
 assert.equal((await run(base,start)).state,"accepted");
 assert.equal((await run(base,start+60000)).state,"cooldown");
 assert.equal((await run(base,start+1800000)).state,"already_attempted");
 const revised={...base,targets:[{...base.targets[0],key:next},{game:"ELGR",date:"2026-12-13",key:other}]};
 assert.equal((await run(revised,start+1800000)).state,"accepted");
 assert.deepEqual(calls,[[key],[other,next].sort()]);
 const mixed={...base,targets:[{...base.targets[0],key:next},{game:"ELGR",date:"2026-12-13",key:"e".repeat(64)}]};
 assert.equal((await run(mixed,start+3600000)).state,"accepted");
 assert.deepEqual(calls[2],["e".repeat(64)]);
});
test("ambiguous response freezes, never repeats; daily cap and clock regression",async()=>{
 const s=store();let calls=0;
 const r=(i)=>({...base,targets:[{game:"LAQU",date:"2026-12-13",key:i.toString(16).padStart(64,"0")}],lane:"sports"});
 const run=(store,i,t,send)=>executeV2Recurring(store,"fake",order(r(i),t),"1",()=>t,send,async()=>r(i));
 const bad=async()=>{calls++;throw Error("lost");};
 assert.equal((await run(s,1,start,bad)).state,"uncertain");
 assert.equal((await run(s,2,start+1800000,bad)).state,"review_required");
 assert.equal(calls,1);
 const cap=store(),ok=async()=>new Response(null,{status:204});
 const noon=Date.parse("2026-12-14T00:00:00Z");
 for(let i=0;i<18;i++)assert.equal((await run(cap,i,noon+i*1800000,ok)).state,"accepted");
 assert.equal((await run(cap,18,noon+18*1800000,ok)).state,"daily_cap");
 assert.equal((await run(cap,19,noon,ok)).state,"clock_regression");
});
test("reservation expiry prevents dispatch",async()=>{
 const s=store();let n=0,calls=0;
 const r=await executeV2Recurring(s,"fake",order(),"1",()=>++n<=2?start:start+301000,async()=>{calls++;return new Response(null,{status:204});},async()=>base);
 assert.equal(r.state,"reservation_expired");assert.equal(calls,0);
});

test("distinct due game can start ten minutes later; old key remains deduplicated",async()=>{
 const first=Date.parse("2026-12-14T20:50:00Z");
 const s=store(),calls=[];
 const b={...base,generated:first/1000-3600,expires:first/1000+86400,
   targets:[{game:"BONO",date:"2026-12-14",key}]};
 const later={...b,targets:[...b.targets,{game:"LAPR",date:"2026-12-14",key:other},{game:"EDMS",date:"2026-12-14",key:next}]};
 const run=(r,t)=>executeV2Recurring(s,"fake",order(r,t),"1",()=>t,async(u,o)=>{
   calls.push(JSON.parse(JSON.parse(o.body).inputs.cloudflare_keys));return new Response(null,{status:204});
 },async()=>r);
 assert.equal((await run(b,first)).state,"accepted");
 assert.equal((await run(later,first+5*60000)).state,"cooldown");
 assert.equal((await run(later,first+10*60000-1)).state,"cooldown");
 assert.equal((await run(later,first+10*60000)).state,"accepted");
 assert.deepEqual(calls,[[key],[other,next].sort()]);
 assert.equal((await run(later,first+20*60000)).state,"already_attempted");
 assert.equal(calls.length,2);
 assert.equal(s.meta.count,2);
});
