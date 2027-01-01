import assert from 'node:assert/strict';
import {observeSource} from './publication-source-observer.mjs';
const repo='luisrequenaguerra/lotoscan',a='1'.repeat(40),b='2'.repeat(40),c='3'.repeat(40);
const now=Date.parse('2026-12-31T20:51:50Z');
const own={repository:{full_name:repo},head_repository:{full_name:repo},head_branch:'main',status:'completed',conclusion:'success',updated_at:'2026-12-31T20:50:50Z'};
const run={...own,name:'LotoScan - Sondeo nocturno V2',path:'.github/workflows/sondeo-nocturno-selectivo.yml',event:'workflow_dispatch',head_sha:a,id:53036252897};
const page={...own,path:'dynamic/pages/pages-build-deployment',event:'dynamic',head_sha:b,id:53036301047,updated_at:'2026-12-31T20:51:38Z'};
const common={run,clock:()=>now,wait:async()=>{}};
const fail=async()=>{throw Error('unexpected network')};
for(const r of [{...run,head_branch:'other'},{...run,conclusion:'failure'},{...run,head_repository:{full_name:'fork/other'}},{...run,path:'fake'},{...run,name:'fake'}])assert.equal((await observeSource({...common,run:r,read:fail})).state,'ignored');
assert.equal((await observeSource({...common,run:{...run,updated_at:'2026-12-31T20:40:00Z'},read:fail})).state,'stale_source');
assert.equal((await observeSource({...common,read:async p=>{assert.equal(p,'/git/ref/heads/main');return {object:{sha:a}}}})).state,'unchanged');
function fixture({files=[{filename:'resultados/selae-interfaz.json'}],list=[[page]],ancestry='ahead'}={}){
 let polls=0,waits=0,reads=0;
 return {read:async p=>{reads++;if(p==='/git/ref/heads/main')return {object:{sha:b}};if(p==='/compare/'+a+'...'+b)return {status:'ahead',files};if(p.startsWith('/actions/runs?'))return {workflow_runs:list[Math.min(polls++,list.length-1)]};if(p.startsWith('/compare/'+b+'...'))return {status:ancestry};throw Error(p)},wait:async ms=>{assert.equal(ms,10000);waits++},stats:()=>({polls,waits,reads})};
}
let f=fixture({files:[{filename:'datos/lotoscan/control_http/estado.json'}]});
assert.equal((await observeSource({...common,...f})).state,'unchanged_results');assert.equal(f.stats().polls,0);
f=fixture({list:[[],[{...page,conclusion:'cancelled'}],[page]]});
let r=await observeSource({...common,...f});assert.equal(r.state,'candidate');assert.equal(r.release,b);assert.equal(r.pagesToObservationMs,12000);assert.equal(r.attempts,3);assert.equal(f.stats().waits,2);
f=fixture({list:[[{...page,head_sha:c}]]});
r=await observeSource({...common,...f});assert.equal(r.state,'candidate');assert.equal(r.release,c);
f=fixture({list:[[{...page,head_sha:a}]],ancestry:'behind'});
r=await observeSource({...common,...f});assert.equal(r.state,'awaiting_pages');assert.deepEqual(f.stats(),{polls:6,waits:5,reads:14});
f=fixture({files:Array(300).fill({filename:'resultados/selae-interfaz.json'})});assert.equal((await observeSource({...common,...f})).state,'review');
console.log('PASS source gate: observed BONO fixture, no-change, foreign/canceled events, newer ancestor, bounded timeout, no production operations');
