import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {drawQuality} from './publication-quality.mjs';
import {createPublicationPlanner} from './publication-planner.mjs';
import prize from '../../integration/prize-engine.js';
const f=JSON.parse(readFileSync(new URL('./horse-production-20261227.fixture.json',import.meta.url)));
const {date,games,evidence}=f;
const old=createRequire(import.meta.url)(process.env.OLD_HORSE_ENGINE).createPrizeEngine();
const patched=prize.createPrizeEngine();
const previous={release:'a'.repeat(40),rows:new Map()},current={release:'b'.repeat(40),rows:new Map()},carry=[];
for(const code of ['LOTU','QUPL']){
 const row=games[code],key=code+':'+date;
 assert.equal(old.horseEvidenceReady(code,date,row,evidence),false,'production rejection reproduced '+code);
 assert.equal(patched.horseEvidenceReady(code,date,row,evidence),true);
 assert.equal(drawQuality(code,date,row,evidence),null);
 for(const mutate of [
  d=>delete d.sources[0].provenance,
  d=>d.sources[0].provenance.date='2026-12-26',
  d=>d.sources[0].provenance.link='https://drive.google.com/file/d/invalid/view',
  d=>d.sources[0].provenance.event_url='https://example.com/',
  d=>d.sources[0].sha256='invalid',
  d=>d.sources[1].sha256='invalid',
  d=>d.sources[1].races=[1,2,3,4],
  d=>d.final[4].winners=[9]
 ]){
  const copy=structuredClone(evidence);mutate(copy);
  assert.equal(drawQuality(code,date,row,copy),'horse_complement_missing');
 }
 const item={code,date,drawId:row.draw.id_sorteo,round:null,season:null,fingerprint:'c'.repeat(64),digest:'d'.repeat(64),supplementDigest:'e'.repeat(64)};
 previous.rows.set(key,{...item,reason:'horse_complement_missing'});
 current.rows.set(key,{...item,reason:null});
 carry.push({key,drawId:item.drawId,reason:'horse_complement_missing'});
}
const planner=createPublicationPlanner({});
const plan=planner.plan(previous,current,carry);
assert.equal(plan.conflicts.length,0);assert.equal(plan.blocked.length,0);
assert.deepEqual(plan.events.map(e=>e.key).sort(),carry.map(e=>e.key).sort());
assert.equal(planner.plan(current,current,[]).events.length,0);
console.log('PASS real production regression: old engine rejects both, corrected engine accepts both; blocked carry recovered without duplicate on subsequent unchanged release.');
