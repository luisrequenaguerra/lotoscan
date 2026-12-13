import assert from "node:assert/strict";
import {test} from "node:test";
import {v2PilotOrder,executeV2Pilot} from "./dashboard-worker.mjs";
const source="a".repeat(40),key="b".repeat(64),other="c".repeat(64);
const negative=Date.parse("2026-12-13T10:25:00Z"),evening=Date.parse("2026-12-13T20:45:00Z");
const idle={scope:"v2",action:"idle",source,dispatch:false};
const active={...idle,action:"candidate",lane:"general",targets:[{game:"BONO",date:"2026-12-13",key},{game:"ELGR",date:"2026-12-13",key:other}]};
function store(){
 const rows=new Map();
 return {rows,sql:{exec(q,...a){
  if(q.startsWith("CREATE"))return {};
  if(q.startsWith("SELECT"))return {toArray:()=>rows.has(a[0])?[rows.get(a[0])]:[]};
  if(q.startsWith("INSERT")){assert(!rows.has(a[0]));rows.set(a[0],{state:a[1]});return {};}
  if(q.startsWith("UPDATE")){rows.set(a[2],{state:a[0],status:a[1]});return {};}
  throw Error("unexpected SQL");
 }},transactionSync:f=>f(),sync:async()=>{}};
}
test("pilot only idle negative or one eligible Bonoloto, strictly bounded",()=>{
 assert.deepEqual(v2PilotOrder(idle,negative).keys,[]);
 assert.deepEqual(v2PilotOrder(active,evening).keys,[key]);
 assert.equal(v2PilotOrder(active,negative),null);
 assert.equal(v2PilotOrder(idle,evening),null);
 assert.equal(v2PilotOrder({...active,lane:"sports"},evening),null);
 assert.equal(v2PilotOrder({...active,targets:[active.targets[1]]},evening),null);
 assert.equal(v2PilotOrder(active,evening+2*3600000),null);
 assert.equal(v2PilotOrder({...active,scope:"lnac"},evening),null);
});
test("durable reservation, one request, exact inputs, no forced polling",async()=>{
 const s=store(),o=v2PilotOrder(active,evening);let calls=0;
 const send=async(url,opt)=>{
   calls++;assert.equal(s.rows.get(o.id).state,"reserved");
   assert.equal(url,"https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/workflows/sondeo-nocturno-selectivo.yml/dispatches");
   assert.equal(opt.method,"POST");assert.equal(opt.redirect,"manual");
   assert.deepEqual(JSON.parse(opt.body),{ref:"main",inputs:{forzar:false,solo_lectura:false,solo_plan:false,cloudflare_source:source,cloudflare_keys:JSON.stringify([key]),cloudflare_lane:"general"}});
   return new Response(null,{status:204});
 };
 const run=()=>executeV2Pilot(s,"fake",o,()=>evening,send,async()=>active);
 assert.equal((await run()).state,"accepted");
 assert.equal((await run()).state,"duplicate_blocked");
 assert.equal(calls,1);
});
test("changed or completed intent never dispatches, ambiguous response not retried",async()=>{
 const s=store(),o=v2PilotOrder(active,evening);let calls=0;
 const send=async()=>{calls++;throw Error("lost response");};
 assert.equal((await executeV2Pilot(s,"fake",o,()=>evening,send,async()=>idle)).state,"changed_before_reservation");
 assert.equal(calls,0);
 const run=()=>executeV2Pilot(s,"fake",o,()=>evening,send,async()=>active);
 assert.equal((await run()).state,"uncertain");
 assert.equal((await run()).state,"duplicate_blocked");assert.equal(calls,1);
});
test("negative probe submits empty list only, and expiry during reserve prevents POST",async()=>{
 const s=store(),o=v2PilotOrder(idle,negative);let calls=0;
 const send=async(url,opt)=>{calls++;assert.equal(JSON.parse(opt.body).inputs.cloudflare_keys,"[]");return new Response(null,{status:204});};
 assert.equal((await executeV2Pilot(s,"fake",o,()=>negative,send,async()=>idle)).state,"accepted");
 const e=v2PilotOrder(active,evening);let n=0;
 assert.equal((await executeV2Pilot(s,"fake",e,()=>n++?evening+2*3600000:evening,send,async()=>active)).state,"reservation_expired");
 assert.equal(calls,1);
});
