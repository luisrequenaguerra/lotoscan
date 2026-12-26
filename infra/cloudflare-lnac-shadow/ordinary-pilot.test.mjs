import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {pilotSlot,activityDecision,budgetDecision,inspectOrdinary,executeOrdinaryPilot,scheduleOrdinaryPilot} from "./ordinary-pilot.mjs";
const now=Date.parse("2026-12-31T21:10:00Z"),slot=pilotSlot(now),order={slot};
const sha="a".repeat(40), env={LNAC_ORDINARY_PILOT_MODE:"dispatch",GITHUB_READ_TOKEN:"read",GITHUB_DISPATCH_TOKEN:"write"};
const response=(obj,status=200)=>({status,json:async()=>obj});
function store(){
 const rows=new Map();
 return {rows,transactionSync:f=>f(),sync:async()=>{},sql:{exec(q,...args){
  if(q.startsWith("SELECT slot,at,state"))return {toArray:()=>[...rows.values()].sort((a,b)=>b.at-a.at).slice(0,1)};
  if(q.startsWith("SELECT slot FROM"))return {toArray:()=>rows.has(args[0])?[rows.get(args[0])]:[]};
  if(q.startsWith("INSERT"))rows.set(args[0],{slot:args[0],at:args[1],state:args[2]});
  if(q.startsWith("UPDATE"))rows.get(args[1]).state=args[0];
 }}};
}
function fetcher({published=false,runs=[],post=204,id="1333309105",kind="ordinario",missing=false,budget={last:0,until:0,reservations_v2:[]}}={}){
 const calls=[];
 const fn=async(url,opt)=>{
  calls.push({url,opt});
  if(url.endsWith("/git/ref/heads/main"))return response({object:{sha}});
  if(url.includes("/manifest.json?"))return response({draws:published?[{date:"2026-12-31",file:"result.json"}]:[]});
  if(url.includes("/calendario.json?"))return response({draws:missing?{}:{[id]:{id,kind,date:"2026-12-31",status:"programado"}}});
  if(url.includes("/estado.json?"))return response(budget);
  if(url.includes("/runs?"))return response({total_count:runs.length,workflow_runs:runs});
  if(url.endsWith("/dispatches")){if(post==="throw")throw Error("network");return response({},post);}
  throw Error("unexpected URL");
 };
 return {fn,calls};
}
test("six bounded opportunities, midnight previous day, no annual recurrence",()=>{
 for(const t of ["2026-12-31T21:10:00Z","2026-12-31T21:40:00Z","2026-12-31T22:10:00Z","2026-12-31T22:40:00Z","2026-12-31T23:10:00Z","2027-01-01T01:10:00Z"]){
  const n=Date.parse(t);assert.ok(pilotSlot(n));assert.ok(pilotSlot(n+299999));assert.equal(pilotSlot(n+300000),null);
 }
 assert.equal(pilotSlot(now-1),null);assert.equal(pilotSlot(Date.parse("2026-12-24T21:10:00Z")),null);assert.equal(pilotSlot(Date.parse("2027-12-31T21:10:00Z")),null);
});
test("reads pinned main, exact Python-compatible key",async()=>{
 const f=fetcher();const r=await inspectOrdinary(f.fn,"read",now);
 assert.equal(r.state,"candidate");
 const key=createHash("sha256").update(JSON.stringify(["2026-12-31","1333309105",slot])).digest("hex");
 assert.deepEqual(r.order,{source:sha,slot,day:"2026-12-31",key});
 assert.equal(f.calls.filter(c=>c.url.includes("?ref="+sha)).length,3);
});
test("published, missing, special and wrong identity fail closed",async()=>{
 for(const [options,state] of [[{published:true},"existing_publication"],[{missing:true},"review_identity"],[{kind:"extraordinario"},"review_identity"],[{id:"123456789"},"review_identity"]]){
  const f=fetcher(options);assert.equal((await executeOrdinaryPilot(store(),env,order,()=>now,f.fn)).state,state);
  assert.equal(f.calls.filter(c=>c.opt.method==="POST").length,0);
 }
});
test("active and recent runs block; observe never posts",async()=>{
 for(const status of ["queued","completed"]){
  const f=fetcher({runs:[{status,created_at:new Date(now-60000).toISOString()}]});
  assert.equal((await executeOrdinaryPilot(store(),env,order,()=>now,f.fn)).state,status==="queued"?"active_run":"recent_run");
 }
 const f=fetcher();assert.equal((await executeOrdinaryPilot(store(),{...env,LNAC_ORDINARY_PILOT_MODE:"observe"},order,()=>now,f.fn)).state,"would_dispatch");
 assert.equal(f.calls.filter(c=>c.opt.method==="POST").length,0);
});
test("one dispatch only and exact payload",async()=>{
 const s=store(),f=fetcher();
 assert.equal((await executeOrdinaryPilot(s,env,order,()=>now,f.fn)).state,"accepted");
 assert.equal((await executeOrdinaryPilot(s,env,order,()=>now,f.fn)).state,"already_attempted");
 const posts=f.calls.filter(c=>c.opt.method==="POST");
 assert.equal(posts.length,1);assert.ok(posts[0].url.endsWith("/actualizar-lnac-ordinaria.yml/dispatches"));
 const payload=JSON.parse(posts[0].opt.body);assert.equal(payload.inputs.fecha,"2026-12-31");assert.equal(payload.inputs.solo_lectura,false);assert.equal(payload.inputs.cloudflare_slot,slot);
});
test("changed main or new run after reservation blocks dispatch",async()=>{
 for(const scenario of ["source","run"]){
  const f=fetcher();let count=0;
  const fn=async(url,opt)=>{
   if(scenario==="source"&&url.endsWith("/git/ref/heads/main")&&++count===2)return response({object:{sha:"b".repeat(40)}});
   if(scenario==="run"&&url.includes("/runs?")&&++count===2)return response({total_count:1,workflow_runs:[{status:"queued",created_at:new Date(now).toISOString()}]});
   return f.fn(url,opt);
  };
  assert.equal((await executeOrdinaryPilot(store(),env,order,()=>now,fn)).state,scenario==="source"?"changed_before_dispatch":"active_run");
  assert.equal(f.calls.filter(c=>c.opt.method==="POST").length,0);
 }
});
test("uncertain POST prevents subsequent orders; invalid mode inert",async()=>{
 const s=store(),f=fetcher({post:"throw"});
 assert.equal((await executeOrdinaryPilot(s,env,order,()=>now,f.fn)).state,"uncertain");
 const later=now+1800000;
 assert.equal((await executeOrdinaryPilot(s,env,{slot:pilotSlot(later)},()=>later,f.fn)).state,"review_required");
 const inert=fetcher();
 assert.equal((await executeOrdinaryPilot(store(),{},order,()=>now,inert.fn)).state,"disabled_or_invalid");
 assert.equal(inert.calls.length,0);
});
test("cron adapter disabled by default; stale event never schedules",()=>{
 const ctx={waitUntil:()=>assert.fail("should not schedule")};
 assert.equal(scheduleOrdinaryPilot({cron:"*/5 * * * *",scheduledTime:now},{},ctx,{clock:()=>now}),false);
 assert.equal(scheduleOrdinaryPilot({cron:"*/5 * * * *",scheduledTime:now-600000},env,ctx,{clock:()=>now}),false);
});

test("budget preflight blocks protected, exhausted and recent shared HTTP",async()=>{
 const n=now/1000;
 const cases=[
 [{last:n-600,until:n+60,reservations_v2:[n-600]},"http_deferred"],
 [{last:n-400,until:0,reservations_v2:[n-900,n-800,n-700,n-600,n-500,n-400]},"http_deferred"],
 [{last:n-60,until:0,reservations_v2:[n-60]},"recent_shared_http"],
 [{last:n-600,until:0},"http_deferred"],
 [{last:n-600,until:0,reservations_v2:null},"review_http"],
 [{last:n-600,until:0,reservations_v2:[n-500]},"review_http"],
 [{last:n-600,until:0,reservations_v2:[n-600]},"candidate"]
 ];
 for(const [budget,expected] of cases){
  assert.equal(budgetDecision(budget,now),expected);
  const f=fetcher({budget});
  const result=await executeOrdinaryPilot(store(),env,order,()=>now,f.fn);
  assert.equal(result.state,expected==="candidate"?"accepted":expected);
  assert.equal(f.calls.filter(c=>c.opt.method==="POST").length,expected==="candidate"?1:0);
 }
});
test("shared budget changes after durable reservation: no dispatch",async()=>{
 const f=fetcher(),s=store();let reads=0;
 const fn=async(url,opt)=>{
  if(url.includes("/estado.json?")&&++reads===2)return response({last:now/1000-1,until:now/1000+3600,reservations_v2:[now/1000-1]});
  return f.fn(url,opt);
 };
 assert.equal((await executeOrdinaryPilot(s,env,order,()=>now,fn)).state,"http_deferred");
 assert.equal(f.calls.filter(c=>c.opt.method==="POST").length,0);
});
