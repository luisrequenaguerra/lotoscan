import {drawQuality} from './publication-quality.mjs';
import assert from 'node:assert/strict';
import {webcrypto as c} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createPublicationGate,publicationCrypto} from './publication-gate.mjs';
import routing from '../routing.js';
const key=c.getRandomValues(new Uint8Array(32)), cryptoOps=await publicationCrypto(c,key);
const signingKey=await c.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']);
const sign=async t=>Buffer.from(await c.subtle.sign('HMAC',signingKey,new TextEncoder().encode(t))).toString('hex');
const read=p=>new Uint8Array(readFileSync(new URL('../../'+p,import.meta.url)));
const root='resultados/selae-interfaz.json', normalized=read(root), data=cryptoOps.decodeJson(normalized);
const manifestPath='resultados/lnac/manifest.json',manifest=read(manifestPath);
const hipicaPath='resultados/hipica-complementaria.json',hipica=read(hipicaPath);
const revision='1'.repeat(40), now=1800000000;
let published=true, tamper=false, reads=0;
const route=routing.createRouting(null);
const gate=createPublicationGate({...cryptoOps,publicationKeys:route.publicationKeys,nowSeconds:()=>now,readPublishedArtifact:async(r,p)=>{
 reads++;
 if(!published||r!==revision)throw Error('not published');
 const b=p===root?normalized:p===manifestPath?manifest:p===hipicaPath?hipica:read(p);
 if(tamper){const copy=b.slice();copy[0]^=1;return copy}return b;
}});
const base={v:1,release:revision,issuedAt:now,round:null,season:null,supplementDigest:null};
let accepted=0,blockedIssues=0;
for(const [code,rows] of Object.entries(data.games)){
 const row=Object.values(rows).at(-1),d=row.draw;
 const e={...base,code,date:d.date,drawId:d.id_sorteo,digest:await cryptoOps.hashBytes(normalized),round:d.jornada,season:d.temporada,supplementDigest:['LOTU','QUPL'].includes(code)?await cryptoOps.hashBytes(hipica):null};
 const signature=await sign(gate.signedText(e));
 if(drawQuality(code,d.date,row,cryptoOps.decodeJson(hipica)[d.date])!==null){await assert.rejects(gate.accept(e,signature));blockedIssues++;continue;}
 const verified=await gate.accept(e,signature);
 assert.ok(verified.snapshot.games[code][d.date]);assert.equal(verified.keys.length,['LAQU','QGOL'].includes(code)?2:1);
 accepted++;
 const before=reads;await assert.rejects(gate.accept({...e,issuedAt:now-1},signature));assert.equal(reads,before);
}
const n=cryptoOps.decodeJson(manifest).draws[0],file=n.file.slice(2),bytes=read(file),draw=cryptoOps.decodeJson(bytes);
const e={...base,code:'LNAC',date:n.date,drawId:draw.drawIdSorteo,digest:await cryptoOps.hashBytes(manifest),supplementDigest:await cryptoOps.hashBytes(bytes)};
const sig=await sign(gate.signedText(e));
assert.equal((await gate.accept(e,sig)).snapshot.national[n.date].drawIdSorteo,e.drawId);
let extras=0;
for(const item of cryptoOps.decodeJson(manifest).draws.filter(x=>x.file.includes('/extra'))){
 const bytes=read(item.file.slice(2)),draw=cryptoOps.decodeJson(bytes);
 const extra={...base,code:'LNAC',date:item.date,drawId:draw.drawIdSorteo,digest:await cryptoOps.hashBytes(manifest),supplementDigest:await cryptoOps.hashBytes(bytes)};
 assert.equal((await gate.accept(extra,await sign(gate.signedText(extra)))).snapshot.national[item.date].modelDraw,draw.modelDraw);
 if(draw.modelDraw===108)assert.ok(bytes.length>262144,'Christmas fixture must cover former limit');
 extras++;
}
assert.ok(extras>0);
console.log('National extraordinary manifests verified: '+extras);
published=false;await assert.rejects(gate.accept(e,sig));published=true;
tamper=true;await assert.rejects(gate.accept(e,sig));tamper=false;
const before=reads;await assert.rejects(gate.accept(e,'0'.repeat(64)));assert.equal(reads,before);
await assert.rejects(publicationCrypto(c,new Uint8Array(16)));
console.log(JSON.stringify({normalizedGamesAccepted:accepted,normalizedGamesBlockedForIssues:blockedIssues,nationalAccepted:true,realHmac:true,modifiedBytesRejected:true,unpublishedReleaseRejected:true}));
