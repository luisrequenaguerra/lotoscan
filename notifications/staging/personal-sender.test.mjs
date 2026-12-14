import assert from 'node:assert/strict';
import {createPersonalSender} from './personal-sender.mjs';
let calls=0;
const sender=createPersonalSender({openSubscription:async(c,id)=>{assert.equal(c,'cipher');assert.equal(id,'device');return {endpoint:'fixture'}},pushDeps:{},transport:async(d,s,n)=>{calls++;assert.equal(s.endpoint,'fixture');assert.equal(n,2);return {outcome:'accepted'}}});
assert.equal((await sender({endpointCipher:'cipher',installationId:'device',count:2})).outcome,'accepted');
for(const count of [0,101,1.5])await assert.rejects(sender({endpointCipher:'cipher',installationId:'device',count}));
assert.equal(calls,1);
console.log('Personal sender adapter: validation and transport handoff verified');
