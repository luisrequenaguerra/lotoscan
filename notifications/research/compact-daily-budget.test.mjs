import assert from 'node:assert/strict';
import {projectDay,limits,patterns} from './compact-daily-budget.mjs';
const zero={one:0,three:0,onePass:0,mixed:0};
const base={registrations:zero,deliveries:zero,chains:[],otherWrites:0,otherReads:0,deliveryReadEstimate:0,registrationReadEstimate:0,otherQueueOps:0,extraWakeMessages:0,extraRetryReads:0};
const run=extra=>projectDay({...base,...extra});
assert.deepEqual(limits,{writes:100000,reads:5000000,queueOps:10000});
assert.equal(run({}).status,'within_target');
const christmas=run({deliveries:{...zero,one:10000},chains:[10000]});
assert.equal(christmas.deliveryWrites,30000);
assert.equal(christmas.idealWakes,556);
assert.equal(christmas.resources.queueOps.usage,1668);
const newUsers=run({registrations:{...zero,one:10000},deliveries:{...zero,one:10000},chains:[10000]});
assert.equal(newUsers.resources.writes.usage,80000);
assert.equal(newUsers.resources.writes.headroom,0);
assert.equal(newUsers.status,'within_target');
assert.equal(run({registrations:{...zero,one:10000},deliveries:{...zero,one:10000},chains:[10000],otherWrites:1}).status,'over_target');
const mixed=run({deliveries:{...zero,one:8000,mixed:2000},chains:[8000,2000],otherWrites:10000,extraWakeMessages:20,extraRetryReads:20,otherQueueOps:100});
assert.equal(mixed.deliveryWrites,56000);
assert.equal(mixed.resources.writes.usage,66000);
assert.equal(mixed.resources.queueOps.usage,1851);
// Exact composition of the 10k scale test; reading estimates are explicit
// planning inputs, not measured population totals.
const scale=run({deliveries:{...zero,one:8000,onePass:2000},chains:[10000],otherWrites:10000,deliveryReadEstimate:Math.ceil(911*10000/18),extraWakeMessages:20,extraRetryReads:20,otherQueueOps:100});
assert.equal(scale.deliveryWrites,50000);
assert.equal(scale.resources.writes.usage,60000);
assert.equal(scale.resources.writes.headroom,20000);
assert.equal(scale.resources.queueOps.usage,1848);
assert.equal(scale.status,'within_target');
const fullPage=run({registrations:{...zero,one:14,onePass:4},deliveries:{...zero,one:14,onePass:4},chains:[18],deliveryReadEstimate:911,registrationReadEstimate:104});
assert.equal(fullPage.registrationWrites,118); // standalone rates; observed 116 due to shared cohort routes
assert.equal(fullPage.deliveryWrites,94); // matches actual D1 page
assert.equal(fullPage.idealWakes,1);
const stretch=run({deliveries:{...zero,one:40000},chains:[40000]});
assert.equal(stretch.resources.writes.usage,120000);
assert.equal(stretch.resources.writes.status,'over_limit');
assert.equal(stretch.resources.queueOps.usage,6669);
assert.equal(run({deliveries:{...zero,one:40000},chains:[40000],pageSize:8}).resources.queueOps.status,'over_limit');
assert.equal(run({deliveryReadEstimate:4000001}).resources.reads.status,'over_target');
assert.equal(run({deliveryReadEstimate:5000001}).status,'over_limit');
assert.throws(()=>run({deliveries:{...zero,one:1},chains:[]}),/chain total/);
assert.throws(()=>run({otherWrites:-1}),/budget input/);
assert.throws(()=>run({registrations:{one:1,three:0}}),/pattern counts/);
assert.throws(()=>run({otherReads:undefined}),/budget input/);
console.log('DAILY_BUDGET: validated model, 80% target, independent chains, overhead, unknown inputs rejected; planning only');
console.log('DAILY_BUDGET_CASES '+JSON.stringify({christmas,newUsers,mixed,scale,fullPage,stretch}));
