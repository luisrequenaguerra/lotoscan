import test from "node:test";
import assert from "node:assert/strict";
import {orderAt,preflightAt,activityDecision,inspectChristmas,executeChristmasBackup,scheduleChristmasBackup} from "./christmas-backup.mjs";
const now=Date.parse("2026-12-22T12:20:00Z"), order=orderAt(now);
const stamp=n=>new Date(n).toISOString();
const response=(obj,status=200)=>({status,json:async()=>obj});
const env={NAVIDAD_BACKUP_MODE:"dispatch",GITHUB_READ_TOKEN:"read",GITHUB_DISPATCH_TOKEN:"write"};
function store(){
 const rows=new Map();
 return {rows,transactionSync:f=>f(),sync:async()=>{},sql:{exec(q,...args){
  if(q.startsWith("SELECT slot,at,state"))return {toArray:()=>[...rows.values()].sort((a,b)=>b.at-a.at).slice(0,1)};
  if(q.startsWith("SELECT slot FROM"))return {toArray:()=>rows.has(args[0])?[rows.get(args[0])]:[]};
  if(q.startsWith("INSERT"))rows.set(args[0],{slot:args[0],at:args[1],state:args[2]});
  if(q.startsWith("UPDATE"))rows.get(args[1]).state=args[0];
 }}};
}
function fetcher({published=false,runs=[],post=204}={}){
 const calls=[];
 const fn=async(url,opt)=>{
  calls.push({url,opt});
  if(url.includes("/contents/"))return response({draws:published?[{date:"2026-12-22",file:"result.json"}]:[]});
  if(url.includes("/runs?"))return response({total_count:runs.length,workflow_runs:runs});
  if(url.endsWith("/dispatches")){if(post==="throw")throw Error("network");return response({},post);}
  throw Error("unexpected URL");
 };
 return {fn,calls};
}
test("exact eleven windows, disabled outside, no annual recurrence",()=>{
 for(const t of ["12:20","12:50","13:20","13:50","14:20","14:50","15:20","15:50","16:20","16:50","17:00"]){
  const n=Date.parse("2026-12-22T"+t+":00Z");assert.ok(orderAt(n));assert.ok(orderAt(n+299999));assert.equal(orderAt(n+300000),null);
 }
 assert.equal(orderAt(Date.parse("2026-12-22T17:20:00Z")),null);
 assert.equal(orderAt(now-1),null);assert.equal(orderAt(Date.parse("2027-12-22T12:20:00Z")),null);
});
test("activity is conservative",()=>{
 const d=(status,age)=>({total_count:1,workflow_runs:[{status,created_at:stamp(now-age)}]});
 assert.equal(activityDecision(d("queued",3600000),now),"active_run");
 assert.equal(activityDecision(d("completed",600000),now),"recent_run");
 assert.equal(activityDecision(d("completed",1200001),now),"candidate");
 assert.equal(activityDecision({total_count:2,workflow_runs:[]},now),"review_runs");
});
test("already published short circuits; observe never posts",async()=>{
 const p=fetcher({published:true});assert.equal(await inspectChristmas(p.fn,"read",now),"existing_publication");assert.equal(p.calls.length,1);
 const f=fetcher();assert.equal((await executeChristmasBackup(store(),{...env,NAVIDAD_BACKUP_MODE:"observe"},order,()=>now,f.fn)).state,"would_dispatch");assert.equal(f.calls.length,2);
});
test("dispatch only once, rechecks, exact workflow and payload",async()=>{
 const s=store(),f=fetcher();
 assert.equal((await executeChristmasBackup(s,env,order,()=>now,f.fn)).state,"accepted");
 assert.equal((await executeChristmasBackup(s,env,order,()=>now,f.fn)).state,"already_attempted");
 const posts=f.calls.filter(c=>c.opt.method==="POST");
 assert.equal(posts.length,1);assert.ok(posts[0].url.endsWith("/433212242/dispatches"));
 assert.deepEqual(JSON.parse(posts[0].opt.body),{ref:"main",inputs:{cloudflare_slot:order.slot}});
});
test("no POST on run, read failure or uncertainty; uncertainty stops later slot",async()=>{
 for(const status of ["completed","in_progress"]){
  const f=fetcher({runs:[{status,created_at:stamp(now-1000)}]});
  assert.notEqual((await executeChristmasBackup(store(),env,order,()=>now,f.fn)).state,"accepted");
  assert.equal(f.calls.filter(c=>c.opt.method==="POST").length,0);
 }
 const s=store(),f=fetcher({post:"throw"});
 assert.equal((await executeChristmasBackup(s,env,order,()=>now,f.fn)).state,"uncertain");
 const later=now+1800000;
 assert.equal((await executeChristmasBackup(s,env,orderAt(later),()=>later,f.fn)).state,"review_required");
});
test("recheck detects run created while reserving",async()=>{
 const f=fetcher();let reads=0;
 const fn=async(url,opt)=>url.includes("/runs?")&&++reads===2?response({total_count:1,workflow_runs:[{status:"queued",created_at:stamp(now)}]}):f.fn(url,opt);
 assert.equal((await executeChristmasBackup(store(),env,order,()=>now,fn)).state,"active_run");
 assert.equal(f.calls.filter(c=>c.opt.method==="POST").length,0);
});
test("cron adapter never schedules outside or disabled",()=>{
 const ctx={waitUntil:()=>assert.fail("should not schedule")};
 assert.equal(scheduleChristmasBackup({cron:"*/5 * * * *",scheduledTime:now},{},ctx,{clock:()=>now}),false);
 assert.equal(scheduleChristmasBackup({cron:"*/5 * * * *",scheduledTime:now-600000},env,ctx,{clock:()=>now}),false);
});

test("preflight is read-only and never creates a production order",()=>{
 for(const d of [18,19,20,21]){
  const t=Date.parse("2026-12-"+d+"T12:20:00Z");assert.equal(preflightAt(t),true);assert.equal(preflightAt(t+300000),false);assert.equal(orderAt(t),null);
 }
 assert.equal(preflightAt(now),false);assert.equal(preflightAt(Date.parse("2027-12-21T12:20:00Z")),false);
});
