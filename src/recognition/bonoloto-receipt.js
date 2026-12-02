/* Experimental: dos apuestas ordinarias y un sorteo. Fuente tarifa y reintegro: https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/jugar-a-bonoloto */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanBonolotoReceipt=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
function validateBonoloto(r){
 const errors=[],missing=[];
 if(!r||typeof r!=='object')return {ok:false,ready:false,errors:['receipt'],missing,combinationCount:null};
 if(r.game!=='bonoloto')errors.push('game');
 const date=typeof r.drawDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.drawDate)?new Date(r.drawDate+'T00:00:00Z'):null;
 if(!date||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==r.drawDate)errors.push('drawDate');
 if(r.drawCode!=null&&(typeof r.drawCode!=='string'||!/^\d{1,3}$/.test(r.drawCode)||Number(r.drawCode)===0))errors.push('drawCode');
 if(r.modality!=='several'||(r.drawCount??1)!==1)errors.push('modality');
 const a=r.selections;
 if(!Array.isArray(a)||a.length!==2)errors.push('selectionCount');
 else a.forEach((s,i)=>{if(!Array.isArray(s?.main)||s.main.length!==6||new Set(s.main).size!==6||s.main.some(n=>!Number.isInteger(n)||n<1||n>49)||!Array.isArray(s.extra)||s.extra.length!==0)errors.push('selection:'+i);});
 if(r.amountCents!==null&&(!Number.isSafeInteger(r.amountCents)||r.amountCents<0))errors.push('amountCents');
 const c=r.complements;
 if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>k!=='reintegro'))errors.push('complements');
 else if(c.reintegro==null)missing.push('reintegro');
 else if(!Number.isInteger(c.reintegro)||c.reintegro<0||c.reintegro>9)errors.push('reintegro');
 const fields=['game','drawDate','modality','selections','complements.reintegro'];
 if(r.drawCode!=null)fields.push('drawCode');if(r.amountCents!==null)fields.push('amountCents');
 for(const field of fields){const e=r.evidence?.[field];if(!e||!['manual','QR','OCR','barras'].includes(e.source)||e.state!=='confirmed')missing.push(field);}
 return {ok:errors.length===0,ready:errors.length===0&&missing.length===0,errors,missing:[...new Set(missing)],combinationCount:errors.length===0?2:null};
}
function price(r){
 const v=validateBonoloto(r);
 const unknown={cents:null,source:'unknown',rateId:null};
 if(!v.ok)return unknown;
 if(r.amountCents!==null)return {cents:r.amountCents,source:'manual',rateId:null};
 // Coverage of this experiment, not the legal effective dates of the tariff.
 if(r.drawDate<'2026-01-01'||r.drawDate>'2026-12-31')return unknown;
 return {cents:100,source:'tariff',rateId:'BONO-two-2026'};
}
return Object.freeze({validateBonoloto,price});
});
