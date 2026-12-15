import assert from 'node:assert/strict';
import {createGeneralPublisher} from './publisher-general-cycle.mjs';
const A='a'.repeat(40),B='b'.repeat(40),C='c'.repeat(40);
const carry=[{key:'LOTU:2026-12-13',drawId:'1234567890',reason:'horse_complement_missing'}];
function fixture({checkpoint=A,active=null,target=B,events=2,remaining=events,blocked=carry,tickFail=false,maxTicks=9}={}){
 let state={ok:true,pilot:'attested-general-staging',diagnosticVersion:8,migrationReady:true,checkpoint,active,carry:blocked};
 const calls=[];
 const p=createGeneralPublisher({getStatus:async()=>structuredClone(state),latestRelease:async()=>target,nowSeconds:()=>123,maxTicks,
  buildAttested:async(from,to,now,old,retry)=>{calls.push(['build',from,to,now,old,retry]);return {v:2,op:'submit',plan:{from,to,events:Array(events).fill({}),blocked:[],conflicts:[]},proof:old===null?{}:{supersedes:old}}},
  submit:async body=>{calls.push(['submit',body.plan.to]);state.active=body.plan.to;return {ok:true,state:'active',duplicate:false}},
  tick:async()=>{calls.push(['tick']);if(tickFail)return {...state,result:{pages:0,failed:1,stale:0,finished:0}};const pages=remaining>0?1:0;remaining=Math.max(0,remaining-1);const finished=remaining===0?1:0;if(finished){state.checkpoint=state.active;state.active=null}return {...state,result:{pages,failed:0,stale:0,finished}}}
 });return {p,calls};
}
{
 const {p,calls}=fixture({target:A});const r=await p.run();assert.equal(r.state,'done');assert.equal(r.carry,1);assert.deepEqual(calls,[]);
}
{
 const {p,calls}=fixture();const r=await p.run();assert.equal(r.checkpoint,B);assert.equal(r.pages,2);assert.equal(r.submitted,true);assert.deepEqual(calls[0],['build',A,B,123,null,carry]);
}
{
 const {p,calls}=fixture({active:B});const r=await p.run();assert.equal(r.state,'done');assert.equal(r.submitted,false);assert.deepEqual(calls,[['tick'],['tick']]);
}
{
 const {p,calls}=fixture({active:B,target:C});const r=await p.run();assert.equal(r.checkpoint,C);assert.deepEqual(calls[0],['build',A,C,123,B,carry]);
}
{
 const {p,calls}=fixture({events:0});const r=await p.run();assert.equal(r.checkpoint,B);assert.equal(r.ticks,1);
}
{
 const {p,calls}=fixture({events:9});await assert.rejects(p.run(),/event budget/);assert.equal(calls.length,1);
}
{
 const {p,calls}=fixture({active:B,target:A});await assert.rejects(p.run(),/behind active/);assert.deepEqual(calls,[]);
}
{
 const {p,calls}=fixture({tickFail:true});const r=await p.run();assert.equal(r.state,'pending');assert.equal(r.checkpoint,A);assert.equal(r.active,B);assert.equal(r.ticks,1);
}
{
 const {p}=fixture({events:8,maxTicks:2});const r=await p.run();assert.equal(r.state,'pending');assert.equal(r.ticks,2);assert.equal(r.checkpoint,A);
}
{
 const p=createGeneralPublisher({getStatus:async()=>({ok:true,pilot:'status'}),latestRelease:async()=>{throw Error('must not query')}});await assert.rejects(p.run(),/not ready/);
}
console.log('general publisher cycle: passed');
