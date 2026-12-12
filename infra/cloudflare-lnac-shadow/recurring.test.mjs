import assert from "node:assert/strict";
import {test} from "node:test";
import {recurringOrder,executeRecurring} from "./dashboard-worker.mjs";
const sha="a".repeat(40), key="b".repeat(64), other="c".repeat(64);
const start=Date.parse("2026-12-14T00:00:00Z");
const candidate=(keys=[key])=>({action:"candidate",source:sha,keys,base:{reasons:["planner"]}});
function store(){
 const keys=new Map();let meta;
 return {keys,get meta(){return meta;},sql:{exec(q,...a){
  if(q.startsWith("CREATE"))return {};
  if(q.startsWith("SELECT day"))return {toArray:()=>meta?[meta]:[]};
  if(q.startsWith("SELECT id"))return {toArray:()=>keys.has(a[0])?[{id:a[0]}]:[]};
  if(q.startsWith("DELETE")){for(const [k,v] of keys)if(v<a[0])keys.delete(k);return {};}
  if(q.startsWith("INSERT INTO recurring_keys")){assert(!keys.has(a[0]));keys.set(a[0],a[1]);return {};}
  if(q.startsWith("INSERT OR REPLACE")){meta={day:a[0],count:a[1],last:a[2],state:a[3]};return {};}
  if(q.startsWith("UPDATE")){meta.state=a[0];return {};}
  throw Error("unexpected SQL");
 }},transactionSync:f=>f(),sync:async()=>{}};
}
test("disabled by default; only confirmed candidates",()=>{
 assert.equal(recurringOrder(candidate(),undefined),null);
 assert.equal(recurringOrder(candidate(),"0"),null);
 assert.equal(recurringOrder({...candidate(),action:"review"},"1"),null);
 assert.equal(recurringOrder({...candidate(),base:{reasons:["uncertain"]}},"1"),null);
 assert.equal(recurringOrder(candidate([key,key]),"1"),null);
 assert.deepEqual(recurringOrder(candidate(),"1"),{source:sha,keys:[key]});
});
test("no call on changed plan; durable reservation before actual POST",async()=>{
 const s=store(),o=recurringOrder(candidate(),"1");let calls=0;
 const send=async(url,opt)=>{calls++;assert.equal(s.meta.state,"reserved");assert(s.keys.has(key));assert.equal(JSON.parse(opt.body).inputs.cloudflare_keys,JSON.stringify([key]));return new Response(null,{status:204});};
 const run=(now,recheck)=>executeRecurring(s,"fake",o,"1",()=>now,send,recheck);
 assert.equal((await run(start,async()=>candidate([other]))).state,"changed_before_reservation");
 assert.equal(calls,0);
 assert.equal((await run(start,async()=>candidate())).state,"accepted");
 assert.equal((await run(start+60000,async()=>candidate())).state,"cooldown");
 assert.equal((await run(start+1800000,async()=>candidate())).state,"already_attempted");
 assert.equal(calls,1);
});
test("unknown delivery freezes dispatcher; independent backup must take over",async()=>{
 const s=store();let calls=0;
 const send=async()=>{calls++;throw Error("lost response");};
 const run=(keys,now)=>executeRecurring(s,"fake",recurringOrder(candidate(keys),"1"),"1",()=>now,send,async()=>candidate(keys));
 assert.equal((await run([key],start)).state,"uncertain");
 assert.equal((await run([other],start+3600000)).state,"review_required");
 assert.equal(calls,1);
});
test("daily cap and clock regression",async()=>{
 const s=store();let calls=0;
 const send=async()=>{calls++;return new Response(null,{status:204});};
 const run=(i,now)=>{const ks=[i.toString(16).padStart(64,"0")];return executeRecurring(s,"fake",recurringOrder(candidate(ks),"1"),"1",()=>now,send,async()=>candidate(ks));};
 for(let i=0;i<12;i++)assert.equal((await run(i,start+i*1800000)).state,"accepted");
 assert.equal((await run(12,start+12*1800000)).state,"daily_cap");
 assert.equal((await run(13,start)).state,"clock_regression");
 assert.equal((await run(14,start+86400000)).state,"accepted");
 assert.equal(calls,13);
});
