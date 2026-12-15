// A fictional receipt for an isolated engineering test, never a purchased bet.
const demoId='pilot-demo-20261215',demoDate='2026-12-15';
function demoRecord(){
 const evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
 return {kind:'receipt',schemaVersion:1,receipt:{game:'bonoloto',drawDate:demoDate,drawCode:null,drawCount:1,subscription:0,modality:'several',selections:[{main:[1,3,4,7,8,9],extra:[]},{main:[1,3,4,7,8,9],extra:[]}],amountCents:null,complements:{reintegro:0},evidence},drawDates:[demoDate]};
}
export {demoId,demoDate,demoRecord};
