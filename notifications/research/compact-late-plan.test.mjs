import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createCrypto} from '../server/crypto.mjs';
import {planLateSnapshot,closeLateSnapshot} from './compact-late-plan.mjs';
const m=(n,revision=1)=>({ticketId:'receipt:lab-'+n,revision,record:{synthetic:n}});
const a=m(1),b=m(2),c=m(3),d=m(4);
const first=planLateSnapshot(null,1,[a,b]);
assert.equal(first.state,'ready');assert.deepEqual(first.pending,[a,b]);
const closed=closeLateSnapshot(first.ledger,first.pending,'accepted');
assert.ok(closed.heads.every(h=>h.state==='closed'&&!Object.hasOwn(h,'record')));
const next=planLateSnapshot(closed,2,[a,b,c]);
assert.equal(next.state,'ready');assert.deepEqual(next.pending,[c]);
assert.equal(planLateSnapshot(next.ledger,1,[a,b]).state,'stale');
assert.equal(planLateSnapshot(next.ledger,3,[a,b,{...c,record:{changed:true}}]).state,'revision_conflict');
assert.equal(closeLateSnapshot(next.ledger,[m(3,2)],'accepted'),null);
assert.deepEqual(closeLateSnapshot(next.ledger,[c],'unsent'),next.ledger);
const ambiguous=closeLateSnapshot(next.ledger,[c],'unknown');
assert.deepEqual(planLateSnapshot(ambiguous,3,[a,b,c,d]).pending,[d]);
assert.deepEqual(planLateSnapshot(ambiguous,3,[m(1,2),b,c]).pending,[]);
const removed=planLateSnapshot(next.ledger,3,[a,b]);
assert.equal(removed.ledger.heads.find(h=>h.ticketId===c.ticketId).state,'deleted');
assert.equal(planLateSnapshot(removed.ledger,4,[a,b,c]).state,'stale_member');
assert.deepEqual(planLateSnapshot(removed.ledger,4,[a,b,m(3,2)]).pending,[m(3,2)]);
// A closed identity is retained even when omitted and later reappears.
const omitted=planLateSnapshot(ambiguous,4,[]);
assert.deepEqual(planLateSnapshot(omitted.ledger,5,[a,b,c]).pending,[]);
// Encrypted ledger uses the production AES-GCM helper, with a test-only key.
const cipher=createCrypto(webcrypto,new Map([['lab1',webcrypto.getRandomValues(new Uint8Array(32))]]),'lab1');
const context={installationId:'1'.padStart(32,'0'),ticketId:'late-lab-LNAC-2026-12-22',revision:2,purpose:'receipt'};
const sealed=await cipher.seal(next.ledger,context);
assert.ok(!sealed.includes(c.ticketId));
const reopened=await cipher.open(sealed,context);assert.deepEqual(reopened,next.ledger);
await assert.rejects(cipher.open(sealed,{...context,installationId:'2'.padStart(32,'0')}));
await assert.rejects(cipher.open(sealed,{...context,revision:3}));
let ledger=null;
for(let i=1;i<=100;i++){
 const r=planLateSnapshot(ledger,i,[m(i)]);assert.equal(r.state,'ready');ledger=closeLateSnapshot(r.ledger,r.pending,'accepted');
}
assert.equal(planLateSnapshot(ledger,101,[m(101)]).state,'capacity');
console.log('Compact late plan: new ticket only, stale full snapshots, revisions, deletion tombstones, ambiguous stop, bounded encrypted ledger and owner isolation passed; no actual dispatch.');
