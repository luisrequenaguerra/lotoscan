import assert from 'node:assert/strict';
import {createPersonalJournal} from './personal-journal.mjs';
import {createPersonalSync} from './personal-sync.mjs';
import projection from '../receipt-projection.js';
import prize from '../../integration/prize-engine.js';
const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
const installationId='a'.repeat(32),project=projection.createProjection(prize.createPrizeEngine()).project;
const opts={storage,installationId,project};
let journal=createPersonalJournal(opts);
const date='2026-12-12',evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
const receipt={game:'bonoloto',drawDate:date,drawCode:null,drawCount:1,subscription:0,modality:'several',selections:[{main:[1,3,4,7,8,9],extra:[]},{main:[1,3,4,7,8,9],extra:[]}],amountCents:null,complements:{reintegro:0},evidence};
const records=Array.from({length:5},(_,i)=>({id:'ticket-'+i,kind:'receipt',schemaVersion:1,receipt,drawDates:[date]}));
const calls=[],remote=new Map();let enabled=false,lose=true;
const transport={
 async syncMany(items){calls.push('sync:'+items.length);for(const x of items)remote.set(x.ticketId,{state:'pending',revision:x.revision});if(lose)throw Error('lost response');return items.map(()=> 'registered')},
 async status({ticketId,revision}){calls.push('status');return remote.get(ticketId)??{state:'not_recorded'}},
 async remove({ticketId,revision}){calls.push('remove');remote.set(ticketId,{state:'deleted',revision});return 'deleted'}
};
const make=()=>createPersonalSync({journal,transport,isEnabled:()=>enabled});
let sync=make();
assert.deepEqual(await sync.reconcile(records),{state:'disabled'});
assert.deepEqual(await sync.flush(),{state:'disabled',requests:0});assert.equal(calls.length,0);
enabled=true;await sync.reconcile(records);
assert.deepEqual(await sync.flush(),{state:'interrupted',requests:1});assert.deepEqual(calls,['sync:4']);
assert.equal(journal.list().filter(e=>e.state==='ambiguous').length,4);
// Restart after server committed but response was lost.
journal=createPersonalJournal(opts);sync=make();lose=false;
assert.deepEqual(await sync.flush(),{state:'completed',requests:5});
assert.deepEqual(calls,['sync:4','status','status','status','status','sync:1']);
assert.ok(journal.list().every(e=>e.state==='confirmed'));
calls.length=0;assert.deepEqual(await sync.flush(),{state:'completed',requests:0});assert.equal(calls.length,0);
const edit=structuredClone(records[1]);edit.receipt.complements.reintegro=2;
await sync.reconcile([edit,...records.slice(2)]);
assert.deepEqual(await sync.flush(),{state:'completed',requests:2});assert.deepEqual(calls,['remove','sync:1']);
assert.equal(remote.get('ticket-0').state,'deleted');assert.equal(remote.get('ticket-1').revision,2);
assert.equal(journal.list().find(e=>e.ticketId==='ticket-0').state,'inactive');
await assert.rejects(sync.reconcile([edit,edit]),/wallet identity invalid/);
calls.length=0;enabled=false;assert.deepEqual(await sync.flush(),{state:'disabled',requests:0});assert.equal(calls.length,0);
console.log('Personal sync: explicit consent, full-wallet reconciliation, bounded batches, restart after lost response, edit and deletion priority passed');
