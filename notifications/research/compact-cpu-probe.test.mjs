import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {measureCpuFixture} from './compact-cpu-meter.mjs';
import {createCpuFixture,verifyCpuFixture} from './compact-cpu-probe.mjs';
for(const size of [6,18]){
 const fixture=await createCpuFixture(webcrypto,size);
 const actual=await verifyCpuFixture(webcrypto,fixture);
 assert.deepEqual(actual,{owners:size,tickets:size*5,ordinary:size*5-Math.floor(size/4),passes:Math.floor(size/4),won:size*5});
 if(size===18){
  for(const n of [6,18]){
   const m=await measureCpuFixture(webcrypto,fixture,n);
   assert.equal(m.owners,n);assert.equal(m.tickets,n*5);assert.equal(m.won,n*5);
   assert.equal(m.guardQueries,1);assert.ok(m.elapsedMs>=0);
  }
  await assert.rejects(measureCpuFixture(webcrypto,fixture,12),/CPU probe size/);
 }
 const tampered=structuredClone(fixture);
 // Authenticated encryption must reject a receipt transplanted between owners.
 tampered.owners[0].ordinary=tampered.owners[1].ordinary;
 await assert.rejects(verifyCpuFixture(webcrypto,tampered),/Encrypted payload rejected/);
 console.log('CPU_PROBE_LOCAL '+JSON.stringify(actual));
}
await assert.rejects(createCpuFixture(webcrypto,100),/fixed fixture size/);
