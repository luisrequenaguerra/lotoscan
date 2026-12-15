// Bounded read-only diagnostic: fixed synthetic records, never personal data.
import prize from '../../integration/prize-engine.js';
import {createRegistrationSnapshotReader} from './registration-snapshot-reader.mjs';
const date='2026-12-12';
const shared={drawDate:date,drawCode:null,drawCount:1,subscription:0,amountCents:null};
const evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
const fixtures=Object.freeze({
 bono:{...shared,game:'bonoloto',modality:'several',selections:[{main:[1,3,4,7,8,9],extra:[]},{main:[1,3,4,7,8,9],extra:[]}],complements:{reintegro:0},evidence},
 'lnac-pending':{...shared,drawDate:'2026-12-22',game:'loteria_nacional',modality:'simple',number:'12345',fractionCount:1,series:null,fractions:null,productId:null},
 'lnac-published':{...shared,game:'loteria_nacional',modality:'simple',number:'12345',fractionCount:1,series:null,fractions:null,productId:null}
});
async function measureRegistrationSnapshot(kind,{db,webcrypto,fetcher,nowSeconds}){
 if(!Object.hasOwn(fixtures,kind))throw Error('audit case unavailable');
 const receipt=structuredClone(fixtures[kind]);
 const dates=prize.createPrizeEngine().dates(receipt);
 if(!dates)throw Error('audit fixture invalid');
 let artifactRequests=0,artifacts=0,verifiedBytes=0;
 const reader=createRegistrationSnapshotReader({db,webcrypto,nowSeconds,fetcher:(...args)=>{artifactRequests++;return fetcher(...args)},onArtifact:(_path,n)=>{artifacts++;verifiedBytes+=n}});
 const loaded=await reader.load({kind:'receipt',schemaVersion:1,receipt,drawDates:dates});
 if(loaded.state!=='ready')throw Error('audit snapshot unavailable');
 const result=prize.createPrizeEngine({...loaded.trustedSnapshot,strictHorseEvidence:true}).check(loaded.projected.receipt);
 if(!['won','lost','matched_unpaid','pending','review'].includes(result.state)||artifactRequests!==artifacts*2||verifiedBytes<=0)throw Error('audit invariant');
 return {release:loaded.snapshotRelease,artifactRequests,artifacts,verifiedBytes};
}
export {measureRegistrationSnapshot};
