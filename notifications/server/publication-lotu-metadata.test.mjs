// Offline replay of the exact production checkpoint and deployed result files.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const from='40d56c34f3c5c50eb98ad50862c5de9505858179',to='8817a2fbd6fc873acd4897076b00b1875a0dbbcb';
const root='resultados/selae-interfaz.json';
const load=async(dir,name)=>import(pathToFileURL(resolve(dir,'notifications/server',name)).href);
const hashBytes=async bytes=>createHash('sha256').update(bytes).digest('hex');
const decodeJson=bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
const encodeText=s=>new TextEncoder().encode(s);
const reader=ref=>async path=>new Uint8Array(execFileSync('git',['show',ref+':'+path],{maxBuffer:5*1024*1024,timeout:15000}));
async function planner(dir){
 const {createPublicationPlanner}=await load(dir,'publication-planner.mjs');
 const {nationalArtifactPath,nationalArtifactIdentity}=await load(dir,'national-publication-path.mjs');
 return createPublicationPlanner({hashBytes,decodeJson,encodeText,nationalArtifactPath,nationalArtifactIdentity});
}
const old=await planner(process.argv[2]),fixed=await planner(process.argv[3]);
const [oldA,oldB,a,b]=await Promise.all([old.index(from,reader(from)),old.index(to,reader(to)),fixed.index(from,reader(from)),fixed.index(to,reader(to))]);
const before=old.plan(oldA,oldB),after=fixed.plan(a,b);
assert.deepEqual(before.conflicts,[]);assert.deepEqual(after.conflicts,[]);
assert.ok(before.events.length>8,'reproduce actual stop');
assert.deepEqual(after.events.map(x=>x.key).sort(),['BONO:2027-01-01','EMIL:2027-01-01']);
assert.deepEqual(after.events,before.events.filter(x=>!x.key.startsWith('LOTU:')));
assert.deepEqual(after.blocked,before.blocked.filter(x=>!x.key.startsWith('LOTU:')));
// Three historical rows still lack complementary evidence. The flag removal
// does not create new work, but explicitly carried blocks remain durable.
assert.equal(before.blocked.length,3);
for(const item of before.blocked){assert.equal(a.rows.get(item.key).reason,item.reason);assert.equal(b.rows.get(item.key).reason,item.reason);}
assert.deepEqual(fixed.plan(a,b,before.blocked).blocked,before.blocked);
for(const [key,row] of b.rows){
 const prior=a.rows.get(key);if(!key.startsWith('LOTU:')||!prior)continue;
 assert.equal(prior.fingerprint,row.fingerprint);
 assert.equal(prior.reason,row.reason);
}
const removed=before.events.filter(x=>x.key.startsWith('LOTU:'));assert.ok(removed.length>=7);
const event=removed[0],day=event.draft.date;
const carry=fixed.plan(a,b,[{key:event.key,drawId:event.draft.drawId,reason:'horse_complement_missing'}]);assert.ok(carry.events.some(x=>x.key===event.key),'carried event must not disappear');
async function changed(mutate){
 const read=reader(to);
 return fixed.index(to,async p=>{
  const bytes=await read(p);if(p!==root)return bytes;
  const data=decodeJson(bytes);mutate(data.games.LOTU[day]);return encodeText(JSON.stringify(data));
 });
}
const issue=await changed(r=>r.issues.push('unrecognized_result_issue'));
assert.ok(fixed.plan(a,issue).blocked.some(x=>x.key===event.key&&x.reason==='result_quality'));
const altered=await changed(r=>{r.result={...r.result,regression_probe:1}});
const realChange=fixed.plan(a,altered);assert.ok([...realChange.events,...realChange.blocked].some(x=>x.key===event.key),'actual result changes must remain visible');
console.log(JSON.stringify({marker:'LOTU_METADATA_RECOVERY_PASS',oldEvents:before.events.map(x=>x.key),newEvents:after.events.map(x=>x.key),historicalUnchangedBlocked:before.blocked.length,blocked:after.blocked.length,carryPreserved:true}));
