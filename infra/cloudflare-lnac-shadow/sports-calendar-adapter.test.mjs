import assert from "node:assert/strict";
import {test} from "node:test";
import {sportsCalendarOrder,executeSportsCalendar,scheduleSportsCalendar} from "./sports-calendar-adapter.mjs";
const now=Date.parse("2026-12-17T07:15:00Z");
const order={day:"2026-12-17"};
function store(){
 let row;let syncs=0;
 return {get row(){return row;},get syncs(){return syncs;},sql:{exec(q,...a){
  if(q.startsWith("CREATE"))return {};
  if(q.startsWith("SELECT"))return {toArray:()=>row?[row]:[]};
  if(q.startsWith("INSERT")){row={day:a[0],at:a[1],state:a[2]};return {};}
  if(q.startsWith("UPDATE")){row.state=a[0];row.http_status=a[1];return {};}
  throw Error("unexpected SQL");
 }},transactionSync:f=>f(),sync:async()=>{syncs++;}};
}
test("Madrid daylight saving, exact interval, disabled by default",()=>{
 for(const t of [now-1,now+45*60000])assert.equal(sportsCalendarOrder("1",t),null);
 assert.deepEqual(sportsCalendarOrder("1",now),order);
 assert.equal(sportsCalendarOrder("0",now),null);
 assert.equal(sportsCalendarOrder(undefined,now),null);
 assert.deepEqual(sportsCalendarOrder("1",Date.parse("2026-07-17T06:15:00Z")),{day:"2026-07-17"});
 assert.equal(sportsCalendarOrder("1",Date.parse("2026-07-17T07:15:00Z")),null);
});
test("one durable dispatch per local day with fixed workflow, ref and date",async()=>{
 const s=store();let calls=0;
 const send=async(url,opt)=>{
  assert.equal(s.row.state,"reserved");assert.ok(s.syncs>0);
  assert.equal(url,"https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/workflows/calendario-deportivo-v2.yml/dispatches");
  assert.equal(opt.method,"POST");assert.equal(opt.redirect,"manual");
  assert.deepEqual(JSON.parse(opt.body),{ref:"main",inputs:{cloudflare_day:"2026-12-17"}});
  calls++;return new Response(null,{status:204});
 };
 const run=()=>executeSportsCalendar(s,"test",order,"1",()=>now,send);
 const results=await Promise.all([run(),run(),run()]);
 assert.equal(calls,1);assert.equal(results.filter(x=>x.state==="accepted").length,1);
 assert.equal(results.filter(x=>x.state==="already_attempted").length,2);
});
test("uncertain, 401 and 403 never retry same day; fresh day possible",async()=>{
 for(const status of [0,401,403]){
  const s=store();let calls=0;
  const send=async()=>{calls++;if(!status)throw Error("lost");return new Response(null,{status});};
  const run=(day,t)=>executeSportsCalendar(s,"test",{day},"1",()=>t,send);
  assert.equal((await run(order.day,now)).state,status?"http_review":"uncertain");
  assert.equal((await run(order.day,now+60000)).state,"already_attempted");
  assert.equal(calls,1);
  await run("2026-12-18",now+86400000);
  assert.equal(calls,2);
  assert.equal((await run(order.day,now)).state,"clock_regression");
 }
});
test("outdated order and missing secret cannot create reservation",async()=>{
 const s=store(),send=async()=>{throw Error("unexpected network");};
 for(const [token,o,e] of [["test",{day:"2026-12-16"},"1"],["",order,"1"],["test",order,"0"]])
  assert.equal((await executeSportsCalendar(s,token,o,e,()=>now,send)).state,"disabled_or_invalid");
 assert.equal(s.row,undefined);
});
test("reservation that ages cannot dispatch",async()=>{
 const s=store();let n=0,calls=0;
 const r=await executeSportsCalendar(s,"test",order,"1",()=>n++?now+301000:now,async()=>{calls++;return new Response(null,{status:204});});
 assert.equal(r.state,"reservation_expired");assert.equal(calls,0);
});
test("scheduled hook has no work when disabled or outside time; uses internal gate only",async()=>{
 let work=[],reports=[],calls=0;
 const env={SPORTS_CALENDAR_ENABLED:"0",DISPATCH_PROBE_GATE:{
  idFromName(n){assert.equal(n,"sports-calendar-production");return n;},
  get(){return {async fetch(url,opt){calls++;assert.equal(url,"https://probe.invalid/sports-calendar");assert.deepEqual(JSON.parse(opt.body),order);return Response.json({state:"accepted"});}};}
 }};
 const ctx={waitUntil:p=>work.push(p)};
 assert.equal(scheduleSportsCalendar(env,ctx,{clock:()=>now}),false);
 env.SPORTS_CALENDAR_ENABLED="1";
 assert.equal(scheduleSportsCalendar(env,ctx,{clock:()=>now-1}),false);
 assert.equal(work.length,0);
 assert.equal(scheduleSportsCalendar(env,ctx,{clock:()=>now,report:r=>reports.push(r)}),true);
 await Promise.all(work);assert.equal(calls,1);assert.deepEqual(reports,[{state:"accepted"}]);
});
