import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {webcrypto} from 'node:crypto';
import {historicalFixture} from './pipeline-fixture.mjs';
import {createRegistrationSnapshotReader} from './registration-snapshot-reader.mjs';
import {makeAttestation,deploymentEvidence} from './publication-attestation.mjs';
import wallet from '../../integration/wallet-v1.js';
import prize from '../../integration/prize-engine.js';
import service from '../../integration/wallet-service.js';
const db=new DatabaseSync(':memory:');
db.exec(`CREATE TABLE publication_checkpoint(id INTEGER,release TEXT);CREATE TABLE publication_batches(release TEXT,base_release TEXT,state TEXT,superseded_by TEXT,events_json TEXT,blocked_json TEXT);CREATE TABLE publication_attestations(release TEXT,base_release TEXT,events_json TEXT,blocked_json TEXT,proof_json TEXT);CREATE TABLE notification_test_guard(id INTEGER,environment TEXT);INSERT INTO notification_test_guard VALUES(1,'lotoscan-notifications-staging-v1');`);
const base='a'.repeat(40),release='b'.repeat(40),now=1800000000,repo='luisrequenaguerra/lotoscan',day='2026-12-12',next='2026-12-13';
const root='resultados/selae-interfaz.json',hip='resultados/hipica-complementaria.json',manifest='resultados/lnac/manifest.json',national='resultados/lnac/1331409100.json';
const codes=['BONO','LAPR','EMIL','EDMS','ELGR','LAQU','QGOL','LOTU','QUPL'];
const original=historicalFixture.games.BONO[day];
const docs={[root]:{provider:'SELAE',schema_version:'1',games:Object.fromEntries(codes.map(c=>[c,{[day]:{...structuredClone(original),draw:{...original.draw,game_id:c}},[next]:{...structuredClone(original),draw:{...original.draw,date:next,game_id:c},issues:['incomplete']}}]))},[hip]:{},[manifest]:{version:1,draws:[{date:day,file:'./'+national}]},[national]:{drawIdSorteo:'1331409100',fechaSorteo:day,modelDraw:88,primerPremio:{}}};
let bytes,reads=0,calls=[],alter=null,race=false;
const hash=async b=>Buffer.from(await webcrypto.subtle.digest('SHA-256',b)).toString('hex');
async function install(){
 bytes=Object.fromEntries(Object.entries(docs).map(([p,d])=>[p,new TextEncoder().encode(JSON.stringify(d))]));
 const artifacts={normal:await hash(bytes[root]),hipica:await hash(bytes[hip]),national:await hash(bytes[manifest])};
 const evidence=deploymentEvidence({id:123,path:'dynamic/pages/pages-build-deployment',event:'dynamic',status:'completed',conclusion:'success',head_branch:'main',head_sha:release,repository:{full_name:repo},head_repository:{full_name:repo},updated_at:'2026-12-14T21:01:28Z'},release);
 const att=makeAttestation({from:base,to:release,events:[],blocked:[],conflicts:[]},evidence,artifacts,now);
 db.exec('DELETE FROM publication_checkpoint;DELETE FROM publication_batches;DELETE FROM publication_attestations');
 db.prepare('INSERT INTO publication_checkpoint VALUES(1,?)').run(release);
 db.prepare("INSERT INTO publication_batches VALUES(?,?,'done',NULL,'[]','[]')").run(release,base);
 db.prepare("INSERT INTO publication_attestations VALUES(?,?,'[]','[]',?)").run(release,base,JSON.stringify(att.proof));
}
await install();
const adapter={prepare(sql){reads++;return {first:async()=>db.prepare(sql).get()??null}}};
const fetcher=async(url,init)=>{
 assert.equal(init.redirect,'manual');assert.equal(init.method,'GET');
 const raw='https://raw.githubusercontent.com/'+repo+'/'+release+'/',live='https://luisrequenaguerra.github.io/lotoscan/';
 assert.ok(url.startsWith(raw)||url.startsWith(live));const p=url.slice((url.startsWith(raw)?raw:live).length);
 assert.ok(bytes[p]);calls.push(p);
 if(race){db.prepare("INSERT INTO publication_batches VALUES(?,?,'active',NULL,'[]','[]')").run('c'.repeat(40),release);race=false}
 return new Response(alter===p&&url.startsWith(live)?'{}':bytes[p],{status:200});
};
const reader=createRegistrationSnapshotReader({db:adapter,webcrypto,fetcher,nowSeconds:()=>now});
const engine=prize.createPrizeEngine(),svc=service.createWalletService(wallet,engine);
function record(game,date,number,extra){const a=svc.adaptLegacy({game,date,number,extra});assert.equal(a.ready,true,JSON.stringify(a));return svc.make({id:'ticket',receipt:a.receipt,origin:'manual',createdAt:'2026-12-12T00:00:00Z'})}
const bono=record('bonoloto',day,[1,3,4,7,8,9],0);
assert.deepEqual(await reader.load({kind:'receipt'}),{state:'unsupported'});assert.equal(reads,0);assert.equal(calls.length,0);
let got=await reader.load(bono);assert.equal(got.state,'ready');assert.equal(got.snapshotRelease,release);assert.deepEqual(got.trustedSnapshot,{games:{BONO:{[day]:original}},national:{}});assert.deepEqual(calls,[root,root]);assert.equal(reads,2);
assert.notEqual(prize.createPrizeEngine(got.trustedSnapshot).check(bono.receipt).state,'pending');
calls=[];got=await reader.load(record('bonoloto',next,[1,3,4,7,8,9],0));assert.deepEqual(got.trustedSnapshot,{games:{BONO:{}},national:{}});assert.deepEqual(calls,[root,root]);
calls=[];const ln=record('loteria_nacional',day,'12345',null);
got=await reader.load(ln);assert.deepEqual(got.trustedSnapshot,{games:{},national:{[day]:docs[national]}});assert.deepEqual(calls,[manifest,manifest,national,national]);
calls=[];got=await reader.load(record('loteria_nacional',next,'12345',null));assert.deepEqual(got.trustedSnapshot,{games:{},national:{}});assert.deepEqual(calls,[manifest,manifest]);
alter=root;await assert.rejects(reader.load(bono),/served artifact differs/);alter=null;
race=true;assert.deepEqual(await reader.load(bono),{state:'retry_publication'});calls=[];assert.deepEqual(await reader.load(bono),{state:'retry_publication'});assert.equal(calls.length,0);
await install();db.exec('DELETE FROM notification_test_guard');assert.deepEqual(await reader.load(bono),{state:'retry_publication'});assert.equal(calls.length,0);
db.exec("INSERT INTO notification_test_guard VALUES(1,'lotoscan-notifications-staging-v1')");
docs[manifest].draws.push(structuredClone(docs[manifest].draws[0]));await install();await assert.rejects(reader.load(ln),/national ambiguity/);
docs[manifest].draws.pop();docs[manifest].draws[0].file='./resultados/lnac/../manifest.json';await install();await assert.rejects(reader.load(ln),/unsupported national filename/);
db.close();console.log('Registration snapshot: attested checkpoint, scoped verified bytes, incomplete result exclusion, no API requests, national manifest, publication race and guard passed');
