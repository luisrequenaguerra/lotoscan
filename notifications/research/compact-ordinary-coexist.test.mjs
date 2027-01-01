import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createGroupReserve} from './compact-group-reserve.mjs';
import {createMixedReserve} from './compact-mixed-reserve.mjs';
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
db.exec(readFileSync(new URL('./meter-migrations/0001_synthetic_meter.sql',import.meta.url),'utf8'));
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>({success:true,results:db.prepare(s).all(...args)}),first:async()=>db.prepare(s).get(...args)??null})}}};
let clock=1800000000,seq=100;
const id=n=>n.toString(16).padStart(32,'0'),lease=()=>id(++seq);
const ordinary=createGroupReserve({db:adapter,nowSeconds:()=>clock,coexistMixed:true});
const mixed=createMixedReserve({db:adapter,nowSeconds:()=>clock});
const draw='BONO:2007-01-01',other='EDMS:2007-01-01',deps=['LAPR:2007-01-01','LAPR:2007-01-02'],keys=deps.map(x=>x.replace(':',':date:'));
for(const k of [draw,other,...deps])db.prepare('INSERT INTO lab_draw_epoch VALUES(?,1,1)').run(k);
const a=id(1),b=id(2),c=id(3),d=id(4),e=id(5),f=id(6);
for(const owner of [a,b,c,d,e,f]){
 db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);
 for(const k of [draw,other])db.prepare("INSERT INTO lab_owner_draw(draw_key,owner,revision,cipher,state) VALUES(?,?,1,'synthetic','pending')").run(k,owner);
 db.prepare("INSERT INTO lab_pass(owner,ticket_id,revision,dependencies,cipher,state) VALUES(?,'receipt:pass',1,?,'synthetic-pass','pending')").run(owner,JSON.stringify(keys));
}
const rows=[draw,other].map(draw=>({draw,revision:1,epoch:1,cipher:'synthetic'}));
const pass=[{ticketId:'receipt:pass',revision:1,cipher:'synthetic-pass',evidence:keys.map(key=>({key,epoch:1}))}];
const states=owner=>db.prepare('SELECT state FROM lab_owner_draw WHERE owner=? ORDER BY draw_key').all(owner).map(x=>x.state);
// Ordinary holds both rows: even a pass-only mixed reservation is blocked.
const first=await ordinary.reserve(a,rows,lease());assert.ok(first);
assert.equal(await mixed.reserve(a,[],pass,lease()),null);
assert.equal(await mixed.reserve(a,rows,pass,lease()),null);
assert.equal(await ordinary.authorized(first),true);
assert.equal(await ordinary.settle(first,'accepted'),'sent');
assert.deepEqual(states(a),['sent','sent']);
// Pass-only mixed job blocks ordinary reservation even with all ordinary rows pending.
const second=await mixed.reserve(b,[],pass,lease());assert.ok(second);
assert.equal(await ordinary.reserve(b,rows,lease()),null);
assert.equal(await ordinary.expire(b,second.lease),'unconfirmed');
assert.equal(await mixed.authorized(second),true);
assert.equal(await mixed.settle(second,'accepted'),'sent');
assert.ok(await ordinary.reserve(b,rows,lease()));
// Concurrent attempts on same owner may produce only one active reservation.
const race=await Promise.all([ordinary.reserve(c,rows,lease()),mixed.reserve(c,rows,pass,lease())]);
assert.equal(race.filter(Boolean).length,1);
if(race[0])assert.equal(await ordinary.settle(race[0],'accepted'),'sent');
else assert.equal(await mixed.settle(race[1],'accepted'),'sent');
// Revocation and correction still invalidate ordinary authorization.
const fourth=await ordinary.reserve(d,rows,lease());assert.ok(fourth);
db.prepare('UPDATE lab_installations SET enabled=0 WHERE id=?').run(d);
assert.equal(await ordinary.authorized(fourth),false);
assert.deepEqual(states(d),['revoked','revoked']);
const fifth=await ordinary.reserve(e,rows,lease());assert.ok(fifth);
db.prepare('UPDATE lab_draw_epoch SET epoch=2 WHERE draw_key=?').run(draw);
assert.equal(await ordinary.authorized(fifth),false);
assert.equal(await ordinary.expire(e,fifth.lease),'unconfirmed');
clock+=121;
assert.equal(await ordinary.expire(e,fifth.lease),'stopped');
assert.deepEqual(states(e),['stopped','stopped']);
assert.equal(await ordinary.expire(e,fifth.lease),'unconfirmed');
// Recovery must not touch the live mixed ordinary rows, even after expiry.
const fresh=rows.map(r=>({...r,epoch:r.draw===draw?2:1}));
const mixedOnly=await mixed.reserve(f,fresh,pass,lease());assert.ok(mixedOnly);
assert.equal(await ordinary.expire(f,mixedOnly.lease),'unconfirmed');
assert.equal(await mixed.authorized(mixedOnly),true);
clock+=121;
assert.equal(await ordinary.expire(f,mixedOnly.lease),'unconfirmed');
assert.deepEqual(states(f),['dispatching','dispatching']);
assert.equal(await mixed.settle(mixedOnly,'expired'),'stopped');
assert.deepEqual(states(f),['stopped','stopped']);
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
db.close();
console.log('ORDINARY_COEXIST: ordinary and mixed mutual exclusion, pass-only busy, concurrent claims, correction, revoke, expired lease');
