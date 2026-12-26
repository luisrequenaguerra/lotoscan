import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createWalletNotifications} from './wallet-notifications.mjs';
import wallet from '../../integration/wallet-v1.js';
import prize from '../../integration/prize-engine.js';
import service from '../../integration/wallet-service.js';
import {KEY as journalKey} from './personal-journal.mjs';
import {KEY as consentKey} from './personal-consent.mjs';
const date='2026-11-08',archive=JSON.parse(readFileSync(new URL('../../resultados/selae-interfaz.json',import.meta.url),'utf8'));
const row=archive.games.BONO[date];assert.ok(row);
const engine=prize.createPrizeEngine({games:{BONO:{[date]:row}},national:{}}),svc=service.createWalletService(wallet,engine);
const list=[
 {game:'bonoloto',date:'2026-12-20',number:[1,3,7,9,11,13],entries:[[1,3,7,9,11,13],[2,4,8,10,12,14]],extra:0},
 {game:'euromillones',date:'2026-12-22',number:[1,3,7,9,11],extra:[1,2],elMillon:'AAA00000'},
 {game:'primitiva',date:'2026-12-21',number:[1,3,7,9,11,13],extra:0,joker:null},
 {game:'gordo',date:'2026-12-20',number:[1,3,7,9,11],extra:0},
 {game:'eurodreams',date:'2026-12-21',number:[1,3,7,9,11,13],extra:1},
 {game:'quiniela',date:'2026-12-20',number:'11111111111111',entries:['11111111111111','22222222222222'],extra:'0-0'},
 {game:'quinigol',date:'2026-12-20',number:'0-0,1-1,2-2,0-1,1-0,2-0'},
 {game:'lototurf',date:'2026-12-20',number:[1,3,7,9,11,13],horse:1,reintegro:0},
 {game:'quintuple',date:'2026-12-20',number:[1,2,3,4,5,6]},
 {game:'loteria_nacional',date:'2026-12-22',number:'12345'}
];
const make=(t,id=t.game)=>{
 const a=svc.adaptLegacy(t);assert.equal(a.ready,true,t.game+': '+a.message);
 return svc.make({id,receipt:a.receipt,origin:'manual',createdAt:'2026-12-18T00:00:00Z'});
};
const realId='receipt:8e780bc2-71bb-4718-aefa-653c09d76112';
const records=list.map(t=>make(t,t.game==='loteria_nacional'?realId:t.game));
const old=make({game:'bonoloto',date,number:row.result.numbers,entries:[row.result.numbers,[1,3,7,9,11,13]],extra:row.result.reintegro},'old');
assert.ok(['won','lost','matched_unpaid'].includes(svc.checkRecord(old).state));
const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
const read=()=>wallet.read(storage).wallet;
function write(w){const s=wallet.read(storage);wallet.write(storage,s.raw,w)}
let initial=wallet.empty();
for(const record of [...records,old])initial=wallet.append(initial,record,{allowSimilar:true}).wallet;
write(initial);
const before=storage.getItem(wallet.KEY),calls=[],remote=new Map();let available=false,lose=true,reads=0;
const installationId='a'.repeat(32);
const transport={
 syncMany:async items=>{calls.push(['sync',items.length]);for(const x of items){assert.ok(!Object.hasOwn(x.record,'origin')&&!Object.hasOwn(x.record,'price')&&!Object.hasOwn(x.record,'createdAt'));remote.set(x.ticketId,{state:'pending',revision:x.revision,record:x.record})}if(lose)throw Error('response lost');return items.map(()=> 'registered')},
 status:async ({ticketId})=>{calls.push(['status',ticketId]);const r=remote.get(ticketId);return r?{state:r.state,revision:r.revision}:{state:'not_recorded'}},
 remove:async ({ticketId,revision})=>{calls.push(['remove',ticketId]);remote.set(ticketId,{state:'deleted',revision});return 'deleted'},
 revoke:async()=>{calls.push(['revoke']);remote.clear();return 'revoked'}
};
const opts={storage,installationId,engine,readWallet:()=>{reads++;return read()},transport,available:()=>available,unsubscribe:async()=>true};
let n=createWalletNotifications(opts);
assert.deepEqual(await n.reconcile(),{state:'disabled',requests:0});assert.equal(reads,0);assert.equal(calls.length,0);
assert.throws(()=>n.activate({state:'enrolled',installationId}),/not confirmed/);
assert.deepEqual(await n.deactivate(),{state:'disabled'});assert.equal(calls.length,0);
available=true;assert.throws(()=>n.activate({state:'enrolled',installationId:'b'.repeat(32)}),/not confirmed/);
assert.equal(n.activate({state:'enrolled',installationId}).state,'enabled');
let result=await n.reconcile();assert.equal(result.state,'interrupted');assert.equal(result.settled,1);assert.equal(result.unsupported,0);assert.equal(result.pending,10);
assert.deepEqual(calls,[['sync',4]]);assert.equal(storage.getItem(wallet.KEY),before);
// Actual persisted wallet and journal survive an app restart.
lose=false;n=createWalletNotifications(opts);
for(let i=0;i<4;i++)await n.reconcile();
assert.equal(n.view().confirmed,10);assert.equal(remote.size,10);assert.ok(remote.has(realId));assert.ok(!remote.has('old'));
assert.deepEqual(new Set([...remote.values()].map(x=>x.record.receipt.game)),new Set(list.map(x=>x.game)));
const count=calls.length;assert.equal((await n.reconcile()).requests,0);assert.equal(calls.length,count);
assert.equal(storage.getItem(wallet.KEY),before);
// Edit and delete through the same actual wallet functions as Mis boletos.
let w=read(),original=w.records.find(x=>x.id==='bonoloto');
const changed=svc.make({id:original.id,receipt:{...original.receipt,complements:{...original.receipt.complements,reintegro:2}},origin:original.origin,createdAt:original.createdAt});
w=wallet.replace(w,original.id,changed);w=wallet.remove(w,'euromillones');write(w);
const editStart=calls.length;await n.reconcile();
assert.deepEqual(calls.slice(editStart),[['remove','euromillones'],['sync',1]]);
assert.equal(remote.get('bonoloto').revision,2);assert.equal(remote.get('bonoloto').record.receipt.complements.reintegro,2);assert.equal(remote.get('euromillones').state,'deleted');
const editedRaw=storage.getItem(wallet.KEY);
assert.equal((await n.deactivate()).state,'revoked');assert.equal(remote.size,0);
const stop=calls.length;assert.equal((await n.reconcile()).state,'disabled');assert.equal(calls.length,stop);assert.equal(storage.getItem(wallet.KEY),editedRaw);
assert.ok(storage.getItem(journalKey));assert.ok(storage.getItem(consentKey));
assert.equal(storage.getItem('lotoscan_pilot_device_v1'),null);
// A missing/corrupt snapshot cannot be interpreted as a complete empty wallet.
const secondMap=new Map(),secondStorage={getItem:k=>secondMap.get(k)??null,setItem:(k,v)=>secondMap.set(k,v)};
const second=createWalletNotifications({...opts,storage:secondStorage,installationId:'b'.repeat(32),readWallet:()=>null});
second.activate({state:'enrolled',installationId:'b'.repeat(32)});
await assert.rejects(second.reconcile(),/wallet unavailable/);assert.equal(calls.length,stop);
// Capacity failure is explicit; never a silent partial registration.
const many=createWalletNotifications({...opts,storage:secondStorage,installationId:'b'.repeat(32),readWallet:()=>({...wallet.empty(),records:Array.from({length:101},(_,i)=>({...records[0],id:'many-'+i}))})});
assert.equal((await many.reconcile()).state,'capacity');assert.equal(calls.length,stop);
console.log('Production wallet notifications: ten games, actual wallet edits/deletes, historical exclusion, consent, encrypted-transport boundary (simulated), restart, no duplicate, isolated storage and explicit capacity passed');
