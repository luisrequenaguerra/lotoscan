import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createAccountFounderPolicy} from './account-policy.mjs';
const schema=readFileSync(new URL('./account-policy.sql',import.meta.url),'utf8');
const id=n=>n.toString(16).padStart(32,'0');
function fixture(mode){
 const db=new DatabaseSync(':memory:');db.exec(schema);
 db.prepare('INSERT INTO founder_account_policy VALUES(1,?,0)').run(mode);
 const adapter={prepare(s){return {bind:(...args)=>({all:async()=>({success:true,results:db.prepare(s).all(...args)}),first:async()=>db.prepare(s).get(...args)??null})}}};
 return {db,policy:createAccountFounderPolicy(adapter)};
}
const {db,policy}=fixture('founder_window');
const osCounts={ios:0,android:0};
for(let n=1;n<=10000;n++){
 // Mixed platform scenario: platform is deliberately NOT part of the key.
 const platform=n%2?'ios':'android';osCounts[platform]++;
 assert.deepEqual(await policy.activate(id(n)),{state:'founder',number:n});
}
assert.deepEqual(osCounts,{ios:5000,android:5000});
assert.deepEqual(await policy.activate(id(10001)),{state:'purchase_required'});
// A second device, restore or replay with the same verified account ID.
assert.deepEqual(await policy.activate(id(1)),{state:'founder',number:1});
assert.deepEqual(await policy.activate(id(10000)),{state:'founder',number:10000});
assert.equal(db.prepare('SELECT issued FROM founder_account_policy').get().issued,10000);
db.prepare('DELETE FROM founder_account_entitlements WHERE account_id=?').run(id(5));
assert.deepEqual(await policy.activate(id(10002)),{state:'purchase_required'});
assert.equal(db.prepare('SELECT issued FROM founder_account_policy').get().issued,10000);
db.close();
const early=fixture('founder_window');
assert.equal((await early.policy.activate(id(1))).state,'founder');
early.db.exec("UPDATE founder_account_policy SET mode='paid_only'");
assert.equal((await early.policy.activate(id(2))).state,'purchase_required');
assert.equal((await early.policy.activate(id(1))).state,'founder');
assert.throws(()=>early.db.exec("UPDATE founder_account_policy SET mode='founder_window'"),/invalid founder policy transition/);
early.db.close();
const paid=fixture('paid_only');
assert.equal((await paid.policy.activate(id(1))).state,'purchase_required');
assert.equal(paid.db.prepare('SELECT issued FROM founder_account_policy').get().issued,0);
paid.db.close();
console.log('ACCOUNT_FOUNDERS: 10,000 shared slots (5,000 iOS + 5,000 Android synthetic accounts), 10,001 purchase_required, same account no extra grant, no slot recycling, early closure and paid-only launch');
