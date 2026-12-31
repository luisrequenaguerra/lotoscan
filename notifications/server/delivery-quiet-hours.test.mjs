import assert from 'node:assert/strict';
import {isDeliveryQuiet} from './delivery-quiet-hours.mjs';
import {createDispatchPolicy} from './dispatch-policy.mjs';
const enabled={NOTIFICATIONS_DELIVERY_QUIET_HOURS:'1'},sec=s=>Date.parse(s)/1000;
const cases=[
 ['2026-12-30T22:59:59Z',false],['2026-12-30T23:00:00Z',true],['2026-12-31T06:59:59Z',true],['2026-12-31T07:00:00Z',false],
 ['2027-07-01T21:59:59Z',false],['2027-07-01T22:00:00Z',true],['2027-07-02T05:59:59Z',true],['2027-07-02T06:00:00Z',false],
 ['2027-03-28T00:59:59Z',true],['2027-03-28T01:00:00Z',true],['2027-03-28T06:00:00Z',false],
 ['2027-10-31T00:59:59Z',true],['2027-10-31T01:00:00Z',true],['2027-10-31T07:00:00Z',false]
];
for(const [date,quiet] of cases){assert.equal(isDeliveryQuiet(enabled,sec(date)),quiet,date);assert.equal(isDeliveryQuiet({},sec(date)),false)}
let now=sec('2026-12-30T22:59:59Z'),reserved=0,cancelled=0,sent=0;
const store={
 reserve:async()=>{reserved++;return {id:'sample',attempts:1}},
 authorize:async()=>({id:'sample'}),
 beforeSend:async()=>{now++;return true}, // authorization crosses midnight
 cancelBeforeSend:async()=>{cancelled++;return true},
 settle:async()=>{sent++;return true}
};
const dispatcher=createDispatchPolicy({store,nowSeconds:()=>now,randomToken:()=> 'a'.repeat(32),canSend:t=>!isDeliveryQuiet(enabled,t),send:async(job,beforeSend)=>await beforeSend()?{outcome:'accepted'}:{outcome:'not_authorized'}});
assert.equal(await dispatcher.tick(),'cancelled');assert.equal(reserved,1);assert.equal(cancelled,1);assert.equal(sent,0);
assert.equal(await dispatcher.tick(),'idle');assert.equal(reserved,1);
now=sec('2026-12-31T07:00:00Z');assert.equal(await dispatcher.tick(),'sent');assert.equal(sent,1);
console.log('QUIET_HOURS: winter/summer and DST, final send fence crosses midnight, morning resumes');
