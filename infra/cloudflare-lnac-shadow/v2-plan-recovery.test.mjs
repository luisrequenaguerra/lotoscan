import assert from "node:assert/strict";
import {test} from "node:test";
import {v2RefreshOrder,executeV2PlanRefresh} from "./v2-plan-recovery.mjs";
import {decideV2,v2RecurringOrder} from "./dashboard-worker.mjs";
const now=Date.parse("2026-12-22T21:25:00Z");
const head="a".repeat(40),source="b".repeat(40),generated=now/1000-2400;
const basis=Object.fromEntries(["code","history","interface","calendar","pending","legacy","http"].map(k=>[k,"c".repeat(40)]));
const plan={schema:1,scope:"v2",mode:"shadow_only",dispatch:false,real_http:0,source,basis,step:300,generated,starts:generated,expires:generated+26*3600,intervals:[]};
const broken=decideV2(plan,head,now/1000,{...basis,http:"d".repeat(40)});
function store(){
 let meta;const keys=new Map();
 return {sql:{exec(q,...a){
   if(q.startsWith("CREATE"))return {};
   if(q.startsWith("SELECT day"))return {toArray:()=>meta?[meta]:[]};
   if(q.startsWith("SELECT attempts"))return {toArray:()=>keys.has(a[0])?[keys.get(a[0])]:[]};
   if(q.startsWith("DELETE")){for(const [k,v] of keys)if(v.at<a[0])keys.delete(k);return {};}
   if(q.startsWith("INSERT OR REPLACE INTO v2_refresh_keys")){keys.set(a[0],{attempts:a[1],at:a[2]});return {};}
   if(q.startsWith("INSERT OR REPLACE INTO v2_refresh_meta")){meta={day:a[0],count:a[1],last:a[2]};return {};}
   throw Error(q);
 }},transactionSync:f=>f(),sync:async()=>{}};
}
test("Christmas changes shared HTTP: fail closed for live motor, request only plan refresh",()=>{
 assert.equal(broken.reason,"source_changed");
 assert.equal(v2RecurringOrder(broken,"1",now),null);
 assert.deepEqual(v2RefreshOrder(broken,"1"),{head,source,generated,reason:"source_changed"});
 assert.equal(v2RefreshOrder(broken,"0"),null);
 assert.equal(v2RefreshOrder(decideV2(plan,head,now/1000,basis),"1"),null);
 assert.equal(v2RefreshOrder(decideV2(plan,head,now/1000,null),"1"),null);
 assert.equal(v2RefreshOrder(decideV2(plan,source,generated-1),"1"),null);
 assert.equal(v2RefreshOrder(decideV2(plan,source,plan.expires),"1").reason,"stale_plan");
});
test("dedupe, spacing, two attempts, separate Git-only URL, bounded daily count",async()=>{
 const s=store(),calls=[];
 const send=async(url,opt)=>{calls.push(url);assert.equal(opt.method,"POST");assert.deepEqual(JSON.parse(opt.body),{ref:"main"});assert.ok(url.endsWith("/sincronizar-plan-v2.yml/dispatches"));return new Response(null,{status:204});};
 const run=(r,t)=>executeV2PlanRefresh(s,"fake",v2RefreshOrder(r,"1"),"1",()=>t,send,async()=>r);
 assert.equal((await run(broken,now)).state,"accepted");
 assert.equal((await run(broken,now+300000)).state,"cooldown");
 assert.equal((await run(broken,now+1200000)).state,"accepted");
 assert.equal((await run(broken,now+2400000)).state,"already_attempted");
 for(let i=0;i<2;i++)assert.equal((await run({...broken,refresh:{...broken.refresh,head:String(i+5).repeat(40)}},now+2400000+i*1200000)).state,"accepted");
 assert.equal((await run({...broken,refresh:{...broken.refresh,head:"9".repeat(40)}},now+4800000)).state,"daily_cap");
 assert.equal(calls.length,4);
});
test("a refreshed plan cancels the order both before and after the durable claim",async()=>{
 const s=store(),order=v2RefreshOrder(broken,"1");let calls=0,reads=0;
 const send=async()=>{calls++;return new Response(null,{status:204});};
 const fresh=decideV2(plan,head,now/1000,basis);
 assert.equal((await executeV2PlanRefresh(s,"fake",order,"1",()=>now,send,async()=>fresh)).state,"changed_before_reservation");
 assert.equal((await executeV2PlanRefresh(s,"fake",order,"1",()=>now,send,async()=>++reads===1?broken:fresh)).state,"changed_after_reservation");
 assert.equal(calls,0);
});
test("ambiguous response cannot immediately repeat and never invokes the live motor",async()=>{
 const s=store();let calls=0;
 const run=t=>executeV2PlanRefresh(s,"fake",v2RefreshOrder(broken,"1"),"1",()=>t,async()=>{calls++;throw Error("lost");},async()=>broken);
 assert.equal((await run(now)).state,"uncertain");
 assert.equal((await run(now+300000)).state,"cooldown");
 assert.equal(calls,1);
});
