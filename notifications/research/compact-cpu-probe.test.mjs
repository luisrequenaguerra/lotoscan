import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {measureCpuFixture,measureCpuDiagnostic} from './compact-cpu-meter.mjs';
import {createCpuFixture,verifyCpuFixture} from './compact-cpu-probe.mjs';
for(const size of [6,18]){
 const fixture=await createCpuFixture(webcrypto,size);
 const actual=await verifyCpuFixture(webcrypto,fixture);
 assert.deepEqual(await verifyCpuFixture(webcrypto,fixture,{fast:true}),actual);
 assert.deepEqual(await verifyCpuFixture(webcrypto,fixture,{fast:true,reuseDates:true}),actual);
 assert.deepEqual(actual,{owners:size,tickets:size*5,ordinary:size*5-Math.floor(size/4),passes:Math.floor(size/4),won:size*5});
 if(size===18){
  for(const n of [6,18]){
   const m=await measureCpuFixture(webcrypto,fixture,n);
   assert.equal(m.owners,n);assert.equal(m.tickets,n*5);assert.equal(m.won,n*5);
   assert.equal(m.guardQueries,1);assert.ok(m.elapsedMs>=0);
  }
  await assert.rejects(measureCpuFixture(webcrypto,fixture,12),/CPU probe size/);
  const baseline=await measureCpuDiagnostic(webcrypto,fixture,'baseline');
  assert.equal(baseline.owners,0);assert.equal(baseline.checked,0);assert.equal(baseline.guardQueries,1);
  const decrypted=await measureCpuDiagnostic(webcrypto,fixture,'decrypt');
  assert.deepEqual([decrypted.owners,decrypted.tickets,decrypted.ordinary,decrypted.passes,decrypted.checked],[6,30,29,1,0]);
  const invalid=structuredClone(fixture);invalid.owners[0].ordinary=invalid.owners[1].ordinary;
  await assert.rejects(measureCpuDiagnostic(webcrypto,invalid,'decrypt'),/Encrypted payload rejected/);
  await assert.rejects(measureCpuDiagnostic(webcrypto,fixture,'unknown'),/CPU diagnostic/);

 }
 const tampered=structuredClone(fixture);
 // Authenticated encryption must reject a receipt transplanted between owners.
 tampered.owners[0].ordinary=tampered.owners[1].ordinary;
 await assert.rejects(verifyCpuFixture(webcrypto,tampered),/Encrypted payload rejected/);
 await assert.rejects(verifyCpuFixture(webcrypto,tampered,{fast:true}),/Encrypted payload rejected/);
 console.log('CPU_PROBE_LOCAL '+JSON.stringify(actual));
}
await assert.rejects(createCpuFixture(webcrypto,100),/fixed fixture size/);
