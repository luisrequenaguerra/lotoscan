import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createPushEnrollment,deviceKey} from './push-enrollment.mjs';
import {createPersonalConsent,KEY as consentKey} from './personal-consent.mjs';
import {KEY as journalKey} from './personal-journal.mjs';
const memory=new Map([['lotoscan_integration_wallet_v1','untouched']]);
const storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
const invite='a'.repeat(32),scope='https://luisrequenaguerra.github.io/lotoscan/';
const publicKey='B'+'A'.repeat(86);
let now=1800000000,renewCalls=0,renewResult=null,capCalls=0,compatible=false;
let enabled=false,sub=null,subscribeCalls=0,configCalls=0,enrollCalls=0,syncCalls=0,revokeCalls=0,loseResponse=true,failRevoke=true,remoteOwner=null;
const reg={scope,pushManager:{getSubscription:async()=>sub,subscribe:opts=>{
 subscribeCalls++;assert.equal(opts.userVisibleOnly,true);assert.equal(opts.applicationServerKey.length,65);
 sub={toJSON:()=>({endpoint:'https://web.push.apple.com/synthetic'}),unsubscribe:async()=>{sub=null;return true}};
 return Promise.resolve(sub);
}}};
const transportFor=owner=>({
 config:async i=>{configCalls++;assert.match(i,/^[a-f0-9]{32}$/);return {state:'ready',publicKey}},
 enroll:async(i,s)=>{enrollCalls++;assert.ok(s.endpoint);if(remoteOwner)assert.deepEqual(owner,remoteOwner);remoteOwner=owner;if(loseResponse){loseResponse=false;throw Error('response lost')}return {state:'enrolled',installationId:owner.installationId,expiresAt:now+90*86400}},
 capability:async s=>{capCalls++;assert.ok(s.endpoint);assert.deepEqual(owner,remoteOwner);return {state:'registered'}},
 renew:async s=>{renewCalls++;assert.ok(s.endpoint);assert.deepEqual(owner,remoteOwner);return renewResult??{state:'renewed',expiresAt:now+90*86400}},
 revoke:async()=>{revokeCalls++;if(failRevoke)throw Error('network');remoteOwner=null;return 'revoked'}
});
const makeWallet=({installationId,transport,unsubscribe,available})=>{
 const consent=createPersonalConsent({storage,installationId,transport,unsubscribe});
 return {activate:()=>consent.activate(),reconcile:async()=>{assert.equal(available(),true);assert.equal(consent.isEnabled(),true);syncCalls++;return {state:'completed',requests:1}}};
};
const opts={storage,registration:reg,expectedScope:scope,transportFor,makeWallet,available:()=>enabled,webcrypto,nowSeconds:()=>now,supportsTargets:async()=>compatible};
let c=createPushEnrollment(opts);
assert.throws(()=>createPushEnrollment({...opts,expectedScope:scope+'other/'}),/scope/);
assert.equal(c.view().state,'unavailable');assert.equal((await c.prepare(invite)).state,'unavailable');assert.equal(configCalls,0);
enabled=true;
assert.equal((await c.reconcile()).state,'disabled');assert.equal(subscribeCalls,0);
assert.equal((await c.prepare(invite)).state,'ready');assert.equal(subscribeCalls,0);assert.equal(c.view().ready,true);
const first=JSON.parse(storage.getItem(deviceKey));assert.ok(first.token);assert.equal(storage.getItem(consentKey),null);
const activation=c.activate();assert.equal(subscribeCalls,1,'subscribe must start during the click');
assert.equal((await activation).state,'enrollment_pending');assert.equal(storage.getItem(consentKey),null);
assert.equal((await c.reconcile()).state,'disabled');
c=createPushEnrollment(opts);assert.equal(c.view().state,'enrollment_pending');assert.equal(subscribeCalls,1);
assert.equal((await c.recover()).state,'enabled');assert.equal(enrollCalls,2);
assert.equal(JSON.parse(storage.getItem(deviceKey)).invite,null);
assert.equal((await c.reconcile()).state,'completed');assert.equal(syncCalls,1);
// Recovering a lost enrollment response also stores the real expiration.
assert.equal(renewCalls,0);assert.equal(c.view().renewalDue,false);assert.equal(capCalls,0);
compatible=true;now+=901;assert.equal((await c.reconcile()).state,'completed');assert.equal(capCalls,1);assert.equal(JSON.parse(storage.getItem(deviceKey)).targetedVersion,2);
assert.equal((await c.reconcile()).state,'completed');assert.equal(capCalls,1);
now+=76*86400;
assert.equal(c.view().renewalDue,true);
assert.equal((await c.reconcile()).state,'completed');assert.equal(renewCalls,1);
assert.equal(JSON.parse(storage.getItem(deviceKey)).expiresAt,now+90*86400);
c=createPushEnrollment(opts);assert.equal(c.view().renewalDue,false);
assert.equal((await c.reconcile()).state,'completed');assert.equal(renewCalls,1);
now+=76*86400;renewResult={state:'subscription_changed'};
assert.equal((await c.reconcile()).state,'needs_reenrollment');assert.equal(renewCalls,2);
assert.equal((await c.reconcile()).state,'needs_reenrollment');assert.equal(renewCalls,2);
assert.equal(subscribeCalls,1);renewResult=null;
memory.set(journalKey,JSON.stringify({version:1,installationId:first.installationId,entries:[]}));
assert.equal((await c.deactivate()).state,'revoking');assert.equal(sub,null);
assert.equal((await c.reconcile()).state,'disabled');assert.equal(revokeCalls,1);
assert.equal((await c.prepare('b'.repeat(32))).state,'unavailable');
failRevoke=false;enabled=false;
assert.equal((await c.deactivate()).state,'revoked');assert.equal(revokeCalls,2);
enabled=true;assert.equal((await c.prepare('b'.repeat(32))).state,'ready');
assert.notEqual(JSON.parse(storage.getItem(deviceKey)).installationId,first.installationId);
assert.equal(storage.getItem(journalKey),null);assert.equal(storage.getItem(consentKey),null);
assert.equal((await c.activate()).state,'enabled');assert.equal(subscribeCalls,2);
assert.equal(storage.getItem('lotoscan_integration_wallet_v1'),'untouched');
console.log('Production push enrollment: explicit gesture, no automatic permission, persisted replay, consent, revocation retry and fresh owner passed');
