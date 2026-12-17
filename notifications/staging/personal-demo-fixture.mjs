// A fictional receipt for an isolated engineering test, never a purchased bet.
// Stable synthetic identity across explicit revisions. Preserve the first test's receipt.
const demoId='pilot-demo-20261215',legacyDate='2026-12-15',secondDate='2026-12-16',demoDate='2026-12-17';
function recordFor(date){
 const evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
 return {kind:'receipt',schemaVersion:1,receipt:{game:'bonoloto',drawDate:date,drawCode:null,drawCount:1,subscription:0,modality:'several',selections:[{main:[1,3,4,7,8,9],extra:[]},{main:[1,3,4,7,8,9],extra:[]}],amountCents:null,complements:{reintegro:0},evidence},drawDates:[date]};
}
const demoRecord=()=>recordFor(demoDate),legacyDemoRecord=()=>recordFor(legacyDate),secondDemoRecord=()=>recordFor(secondDate);
export {demoId,demoDate,demoRecord,legacyDemoRecord,secondDemoRecord};
