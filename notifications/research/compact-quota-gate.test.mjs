import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {schema,createQuotaGate} from './compact-quota-gate.mjs';
const db=new DatabaseSync(':memory:');db.exec(schema);
let clock=Date.parse('2026-12-29T23:59:59Z')/1000,fault=null;
const adapter={prepare(sql){return {bind:(...args)=>({all:async()=>{
 if(fault==='before')throw Error('offline');
 const rows=db.prepare(sql).all(...args);
 if(fault==='after')throw Error('response lost after commit');
 return {success:true,results:rows};
}})}}};
const budget={writes:100,reads:1000,queueOps:30};
const gate=createQuotaGate({db:adapter,nowSeconds:()=>clock,budget});
const cost={writes:10,reads:100,queueOps:3};
const results=await Promise.all(Array.from({length:16},()=>gate.reserve(cost)));
assert.equal(results.filter(x=>x.state==='reserved').length,10);
assert.equal(results.filter(x=>x.state==='deferred').length,6);
assert.deepEqual(results.filter(x=>x.state==='reserved').at(-1).used,budget);
assert.equal(db.prepare('SELECT writes FROM lab_quota_day').get().writes,100);
clock++;
assert.equal((await gate.reserve(cost)).day,'2026-12-30');
fault='before';assert.equal((await gate.reserve(cost)).state,'unknown');
fault='after';assert.equal((await gate.reserve(cost)).state,'unknown');
fault=null;
assert.equal(db.prepare("SELECT writes FROM lab_quota_day WHERE day='2026-12-30'").get().writes,20);
assert.equal((await gate.reserve({...cost,queueOps:31})).state,'deferred');
await assert.rejects(gate.reserve({...cost,writes:-1}),/quota input/);
await assert.rejects(gate.reserve({...cost,writes:0}),/quota cost/);
await assert.rejects(gate.reserve({...cost,reads:0}),/quota cost/);
assert.throws(()=>createQuotaGate({db:adapter,nowSeconds:()=>clock,budget:{...budget,writes:100001}}),/quota input/);
// Each resource independently blocks further admissions.
for(const [i,field] of ['writes','reads','queueOps'].entries()){
 clock+=86400;
 const limited={...budget,[field]:cost[field]};
 const g=createQuotaGate({db:adapter,nowSeconds:()=>clock,budget:limited});
 assert.equal((await g.reserve(cost)).state,'reserved');
 assert.equal((await g.reserve(cost)).state,'deferred');
}
console.log('QUOTA_GATE: atomic bounded reservations, concurrent admissions, UTC rollover, individual limits and uncertain commits fail closed');
db.close();
