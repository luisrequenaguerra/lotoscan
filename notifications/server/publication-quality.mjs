import prize from '../../integration/prize-engine.js';
// Notification-side quality boundary shared by planner, intake and runtime.
// The shared prize engine still performs the actual settlement.
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const sports=c=>c==='LAQU'||c==='QGOL',horses=c=>c==='LOTU'||c==='QUPL';
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
function normalizedQuality(code,day,row){
 const d=row?.draw;
 if(!date(day)||d?.date!==day||d?.game_id!==code||typeof d.id_sorteo!=='string'||!/^\d{10}$/.test(d.id_sorteo)||row.source?.provider!=='SELAE'||!Array.isArray(row.issues)||row.issues.some(x=>code!=='LOTU'||x!=='lototurf_C_R_semantics_pending_validation')||!object(row.result)||!Array.isArray(row.prizes)||!row.prizes.length)return 'result_quality';
 if(sports(code)&&(typeof d.jornada!=='string'||!/^[1-9]\d{0,2}$/.test(d.jornada)||typeof d.temporada!=='string'||!/^\d{4}-\d{4}$/.test(d.temporada)||Number(d.temporada.slice(5))!==Number(d.temporada.slice(0,4))+1))return 'sports_identity';
 return null;
}
let evidenceEngine;
function drawQuality(code,day,row,extra){
 const basic=normalizedQuality(code,day,row);
 if(basic!==null||!horses(code))return basic;
 // Lazy: no prize-engine initialization on non-horse-only quality calls.
 evidenceEngine??=prize.createPrizeEngine();
 try{return evidenceEngine.horseEvidenceReady(code,day,row,extra)?null:'horse_complement_missing'}catch{return 'horse_complement_missing'}
}
function qualityHistory(code,rows,hipica=null){
 if(!object(rows))throw Error('invalid history');
 return Object.fromEntries(Object.entries(rows).filter(([day,row])=>drawQuality(code,day,row,hipica?.[day])===null));
}
export {normalizedQuality,drawQuality,qualityHistory};
