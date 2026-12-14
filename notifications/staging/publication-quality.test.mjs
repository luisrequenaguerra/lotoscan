import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createPublicationGate,publicationCrypto} from './publication-gate.mjs';
import {qualityHistory,drawQuality} from './publication-quality.mjs';
import wallet from '../../integration/wallet-v1.js';
import prize from '../../integration/prize-engine.js';
import service from '../../integration/wallet-service.js';
import batch from '../batch-checker.js';
import policy from '../policy.js';
import routing from '../routing.js';
const source=JSON.parse(readFileSync(new URL('../../resultados/selae-interfaz.json',import.meta.url),'utf8'));
const rows=source.games.EDMS,days=Object.keys(rows).sort();
let pair;
for(let i=1;i<days.length;i++){
 const a=days[i-1],b=days[i],gap=(Date.parse(b)-Date.parse(a))/86400000;
 if(new Date(a+'T00:00:00Z').getUTCDay()===1&&gap===3&&!drawQuality('EDMS',a,rows[a])&&!drawQuality('EDMS',b,rows[b]))pair=[a,b];
}
assert.ok(pair,'expected historical Monday/Thursday pair');
const [a,b]=pair,original={[a]:rows[a],[b]:rows[b]},deps={wallet,...prize,...service,policy};
const engine=prize.createPrizeEngine({games:{EDMS:original}}),svc=service.createWalletService(wallet,engine);
const adapted=svc.adaptLegacy({game:'eurodreams',date:a,number:rows[a].result.numbers,extra:rows[a].result.dream});
assert.equal(adapted.ready,true);
// A Monday/Thursday pass requires the weekly subscription flag, not just a count.
const receipt={...adapted.receipt,drawCount:2,subscription:1};
assert.equal(engine.validate(receipt).ready,true);
assert.deepEqual(engine.dates(receipt),pair);
const record=svc.make({id:'synthetic-pass',receipt,origin:'manual',createdAt:'2026-12-01T00:00:00Z'});
const key=webcrypto.getRandomValues(new Uint8Array(32)),ops=await publicationCrypto(webcrypto,key);
const signer=await webcrypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']);
const release='a'.repeat(40),now=1800000000,route=routing.createRouting(null);
async function run(history){
 const bytes=new TextEncoder().encode(JSON.stringify({provider:'SELAE',schema_version:'1',games:{EDMS:history}}));
 const gate=createPublicationGate({...ops,publicationKeys:route.publicationKeys,nowSeconds:()=>now,readPublishedArtifact:async()=>bytes});
 const event={v:1,release,code:'EDMS',date:b,drawId:rows[b].draw.id_sorteo,round:null,season:null,digest:await ops.hashBytes(bytes),supplementDigest:null,issuedAt:now};
 const sig=Buffer.from(await webcrypto.subtle.sign('HMAC',signer,new TextEncoder().encode(gate.signedText(event)))).toString('hex');
 const pub=await gate.accept(event,sig);
 return {snapshot:pub.snapshot,state:batch.createBatchChecker(deps,pub.snapshot).check([record])[0].state};
}
const good=await run(original);
assert.ok(['won','lost','matched_unpaid'].includes(good.state),'complete pass must settle');
for(const row of [{...rows[a],issues:['partial']},{...rows[a],prizes:[]},{...rows[a],draw:{...rows[a].draw,id_sorteo:'invalid'}},{...rows[a],source:{provider:'unknown'}},{...rows[a],result:null}]){
 const out=await run({[a]:row,[b]:rows[b]});assert.equal(out.state,null);assert.deepEqual(Object.keys(out.snapshot.games.EDMS),[b]);
}
assert.equal((await run(original)).state,good.state);
assert.deepEqual(qualityHistory('LOTU',{[a]:{...rows[a],draw:{...rows[a].draw,game_id:'LOTU'}}},{}),{});
console.log('Notification history quality: real EuroDreams two-draw pass, incomplete history withheld, restored data settles with shared engine');
