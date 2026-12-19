import assert from 'node:assert/strict';
import {bindSettings,mountProductionSettings} from './settings-bridge.mjs';
let state='disabled',ready=false,online=true,visible=true,calls=[],time=100000;
const enrollment={view:()=>({state,ready,busy:false}),prepare:async code=>{assert.equal(code,'a'.repeat(32));calls.push('prepare');state='enrollment_pending';ready=true;return {state:'ready'}},activate:async()=>{calls.push('activate');ready=false;state='enabled';return {state}},recover:async()=>({state:'needs_permission'}),prepareStored:async()=>{ready=true;calls.push('prepareStored');return {state:'ready'}},reconcile:async()=>{calls.push('sync');return {state:'completed',requests:1,pending:0}},deactivate:async()=>{calls.push('revoke');state='revoked';ready=false;return {state}}};
const button={setAttribute(k,v){this[k]=v}},status={},cancel={};
const b=bindSettings({enrollment,button,status,cancel,askInvite:()=> 'a'.repeat(32),online:()=>online,visible:()=>visible,now:()=>time});
assert.equal(button['aria-checked'],'false');assert.deepEqual(calls,[]);assert.equal(cancel.hidden,true);
b.refresh();assert.deepEqual(calls,[]);
await b.toggle();assert.deepEqual(calls,['prepare']);assert.equal(button['aria-checked'],'false');assert.equal(cancel.hidden,false);
const activating=b.toggle();assert.equal(calls.at(-1),'activate','activate synchronously during user gesture');
await activating;await Promise.resolve();assert.equal(button['aria-checked'],'true');assert.deepEqual(calls,['prepare','activate','sync']);
b.refresh();assert.equal(calls.length,3);
online=false;b.changed();assert.equal(calls.length,3);assert.equal(button.disabled,true);
online=true;time+=31000;b.resumed();await Promise.resolve();await Promise.resolve();assert.equal(calls.at(-1),'sync');
await b.toggle();assert.equal(calls.at(-1),'revoke');assert.equal(button['aria-checked'],'false');
await b.toggle();assert.equal(cancel.hidden,false);await b.cancelPending();assert.equal(calls.at(-1),'revoke');
assert.equal(mountProductionSettings({rollout:false}),null);
assert.equal(mountProductionSettings({rollout:true,scope:'https://other.example/'}),null);
// Exact production standalone scope only; mounting must not request permission
// or network access before the user opts in and supplies an invitation.
const scope='https://luisrequenaguerra.github.io/lotoscan/';
const memory=new Map(),initialButton={setAttribute(k,v){this[k]=v}},initialStatus={after(){}};
let pushCalls=0,netCalls=0,promptCalls=0;
const originalFetch=globalThis.fetch;
globalThis.fetch=async()=>{netCalls++;throw Error('unexpected request')};
try{
 const opts={rollout:true,scope,registration:{scope,active:{state:'activated'},pushManager:{getSubscription:async()=>{pushCalls++;return null},subscribe:()=>{pushCalls++;throw Error('unexpected permission')}}},storage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)},wallet:{read(){throw Error('unexpected wallet access')}},makeEngine(){throw Error('unexpected engine access')},button:initialButton,status:initialStatus,document:{documentElement:{dataset:{}},visibilityState:'visible',createElement:()=>({})},window:{matchMedia:()=>({matches:false}),prompt:()=>{promptCalls++;return null}},navigator:{standalone:true,onLine:true,serviceWorker:{controller:{scriptURL:scope+'sw.js'}}}};
 assert.equal(mountProductionSettings({...opts,navigator:{...opts.navigator,standalone:false}}),null);
 assert.equal(mountProductionSettings({...opts,registration:{...opts.registration,active:{state:'activating'}}}),null);
 assert.equal(mountProductionSettings({...opts,registration:{...opts.registration,pushManager:null}}),null);
 assert.equal(mountProductionSettings({...opts,document:{...opts.document,documentElement:{dataset:{lotoscanNative:'true'}}}}),null);
 const mounted=mountProductionSettings(opts);assert.ok(mounted);
 assert.equal(initialButton.disabled,false);assert.equal(initialButton['aria-checked'],'false');
 assert.match(initialStatus.textContent,/invitación privada/);
 mounted.refresh();mounted.resumed();mounted.changed();
 assert.equal(netCalls,0);assert.equal(pushCalls,0);assert.equal(promptCalls,0);assert.equal(memory.size,0);
 await mounted.toggle();assert.equal(promptCalls,1);assert.equal(netCalls,0);assert.equal(pushCalls,0);assert.equal(memory.size,0);
 const cloudScope='https://lotoscan-web-preview.luis-requena-guerra.workers.dev/';
 const cfOpts={...opts,scope:cloudScope,registration:{...opts.registration,scope:cloudScope},navigator:{...opts.navigator,serviceWorker:{controller:{scriptURL:cloudScope+'sw.js'}}}};
 assert.ok(mountProductionSettings(cfOpts));
 assert.equal(initialButton.disabled,false);assert.equal(initialButton['aria-checked'],'false');
 assert.equal(mountProductionSettings({...cfOpts,scope:cloudScope+'integracion-app/'}),null);
 assert.equal(mountProductionSettings({...cfOpts,registration:opts.registration}),null);
 assert.equal(mountProductionSettings({...cfOpts,navigator:opts.navigator}),null);
 const other='https://other.luis-requena-guerra.workers.dev/';
 assert.equal(mountProductionSettings({...cfOpts,scope:other,registration:{...cfOpts.registration,scope:other},navigator:{...cfOpts.navigator,serviceWorker:{controller:{scriptURL:other+'sw.js'}}}}),null);
 assert.equal(netCalls,0);assert.equal(pushCalls,0);assert.equal(memory.size,0);
}finally{globalThis.fetch=originalFetch}
console.log('Production settings: disabled default, explicit invitation and permission gesture, offline recovery, opt-out and no background requests without consent passed');
