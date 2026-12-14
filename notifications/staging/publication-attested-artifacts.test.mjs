import {horseFixture,horseRow} from './horse-quality-fixture.mjs';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {makeAttestation,deploymentEvidence} from './publication-attestation.mjs';
import {createAttestedArtifactVerifier} from './publication-attested-artifacts.mjs';
const base='a'.repeat(40),release='b'.repeat(40),repo='luisrequenaguerra/lotoscan',now=1800000000,day='2026-12-14';
const root='resultados/selae-interfaz.json',hip='resultados/hipica-complementaria.json',manifest='resultados/lnac/manifest.json',nationalPath='resultados/lnac/1331600000.json';
const codes=['BONO','LAPR','EMIL','EDMS','ELGR','LAQU','QGOL','LOTU','QUPL'];
const row=code=>['LOTU','QUPL'].includes(code)?horseRow(code,day):({draw:{date:day,game_id:code,id_sorteo:'1331601348',...(['LAQU','QGOL'].includes(code)?{jornada:'15',temporada:'2026-2027'}:{})},source:{provider:'SELAE'},issues:[],result:{},prizes:[{}]});
const evidence=deploymentEvidence({id:123,path:'dynamic/pages/pages-build-deployment',event:'dynamic',status:'completed',conclusion:'success',head_branch:'main',head_sha:release,repository:{full_name:repo},head_repository:{full_name:repo},updated_at:'2026-12-14T21:01:28Z'},release);
const hash=async b=>Buffer.from(await webcrypto.subtle.digest('SHA-256',b)).toString('hex');
async function fixture({mutate=()=>{},events=['BONO','EDMS','LAQU','LOTU','LNAC'],badLive=null,redirect=null}={}){
 const docs={[root]:{provider:'SELAE',schema_version:'1',games:Object.fromEntries(codes.map(c=>[c,{[day]:row(c)}]))},[hip]:{[day]:horseFixture(day)},[manifest]:{version:1,draws:[{date:day,file:'./'+nationalPath}]},[nationalPath]:{drawIdSorteo:'1331600000',fechaSorteo:day,modelDraw:88,primerPremio:{}}};
 mutate(docs);
 const bytes=Object.fromEntries(Object.entries(docs).map(([p,d])=>[p,new TextEncoder().encode(JSON.stringify(d))]));
 const artifacts={normal:await hash(bytes[root]),hipica:await hash(bytes[hip]),national:await hash(bytes[manifest])},nationalDigest=await hash(bytes[nationalPath]);
 const plan={from:base,to:release,blocked:[],conflicts:[],events:events.map(code=>({key:code+':'+day,kind:'new',draft:{v:1,release,code,date:day,drawId:code==='LNAC'?'1331600000':code==='LOTU'?'1331003076':code==='QUPL'?'1331008076':'1331601348',digest:code==='LNAC'?artifacts.national:artifacts.normal,supplementDigest:code==='LNAC'?nationalDigest:['LOTU','QUPL'].includes(code)?artifacts.hipica:null,round:['LAQU','QGOL'].includes(code)?'15':null,season:['LAQU','QGOL'].includes(code)?'2026-2027':null}}))};
 const att=makeAttestation(plan,evidence,artifacts,now),calls=[];
 const fetcher=async(url,init)=>{
  assert.equal(init.redirect,'manual');assert.equal(init.method,'GET');assert.ok(!url.startsWith('https://api.github.com/'));
  const prefix=url.startsWith('https://raw.githubusercontent.com/')?'https://raw.githubusercontent.com/'+repo+'/'+release+'/':'https://luisrequenaguerra.github.io/lotoscan/';
  assert.ok(url.startsWith(prefix));const path=url.slice(prefix.length);assert.ok(bytes[path]);calls.push(path);
  return new Response(path===badLive&&!url.startsWith('https://raw.githubusercontent.com/')?'{}':bytes[path],{status:path===redirect?302:200});
 };
 return {att,calls,verify:createAttestedArtifactVerifier({webcrypto,fetcher,nowSeconds:()=>now}).verifyArtifacts};
}
let f=await fixture();assert.equal(await f.verify(f.att),true);assert.equal(f.calls.length,8);for(const p of [root,hip,manifest,nationalPath])assert.equal(f.calls.filter(x=>x===p).length,2);
f=await fixture({events:[]});assert.equal(await f.verify(f.att),true);assert.equal(f.calls.length,6);
f=await fixture({badLive:root});await assert.rejects(f.verify(f.att),/served artifact differs/);
f=await fixture({redirect:hip});await assert.rejects(f.verify(f.att),/HTTP 302/);
f=await fixture({mutate:d=>d[root].games.BONO[day].issues.push('bad')});await assert.rejects(f.verify(f.att),/draw quality/);
f=await fixture({mutate:d=>d[root].games.LAQU[day].draw.jornada='16'});await assert.rejects(f.verify(f.att),/sports identity/);
f=await fixture({mutate:d=>delete d[hip][day]});await assert.rejects(f.verify(f.att),/horse complement/);
f=await fixture({mutate:d=>d[nationalPath].drawIdSorteo='1331600001'});await assert.rejects(f.verify(f.att),/national identity/);
f=await fixture({mutate:d=>d[manifest].draws[0].file='./resultados/lnac/../manifest.json'});await assert.rejects(f.verify(f.att),/unsupported national filename/);
f=await fixture();f.att.proof.artifacts.hipica='f'.repeat(64);f.att.plan.events.find(e=>e.draft.code==='LOTU').draft.supplementDigest='f'.repeat(64);await assert.rejects(f.verify(f.att),/attested artifact mismatch/);
console.log('Attested artifacts: shared files once, national identity, sports and horse gates, mismatch and redirect rejection, zero GitHub API calls');
