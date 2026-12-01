/* Modelo provisional aislado: no conectado a producción ni a motores de premios. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanReceipt=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const validDate=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;};
const validSet=(a,min,max,lo,hi)=>Array.isArray(a)&&a.length>=lo&&a.length<=hi&&a.every(n=>Number.isInteger(n)&&n>=min&&n<=max)&&new Set(a).size===a.length;
function choose(n,k){let r=1;for(let i=1;i<=k;i++)r=r*(n-i+1)/i;return Math.round(r);}
function validateReceipt(r){
 const errors=[],missing=[];
 if(!r||typeof r!=='object')return {ok:false,errors:['receipt'],missing,combinationCount:null,ready:false};
 if(r.game!=='euromillones')errors.push('unsupported_game');
 if(!validDate(r.drawDate))errors.push('drawDate');
 if(r.drawCode!=null&&(typeof r.drawCode!=='string'||!/^\d{1,3}$/.test(r.drawCode)))errors.push('drawCode');
 if(!['simple','several','multiple'].includes(r.modality))errors.push('modality');
 const a=r.selections;
 if(!Array.isArray(a)||!a.length)errors.push('selections');
 else {
  if(r.modality==='several' ? a.length<2||a.length>20 : a.length!==1)errors.push('selectionCount');
  a.forEach((s,i)=>{
   const m=r.modality==='multiple';
   if(!validSet(s?.main,1,50,5,m?10:5))errors.push('main:'+i);
   if(!validSet(s?.extra,1,12,2,m?5:2))errors.push('extra:'+i);
   if(m&&s?.main?.length===5&&s?.extra?.length===2)errors.push('notMultiple');
  });
 }
 if(r.amountCents!==null&&(!Number.isSafeInteger(r.amountCents)||r.amountCents<0))errors.push('amountCents');
 const c=r.complements;
 if(!c||typeof c!=='object'||Array.isArray(c))errors.push('complements');
 else {
  if(c.elMillon===null||c.elMillon===undefined)missing.push('elMillon');
  else if(typeof c.elMillon!=='string'||!/^[A-Z]{3}\d{5}$/.test(c.elMillon))errors.push('elMillon');
  if(Object.keys(c).some(k=>k!=='elMillon'))errors.push('unsupportedComplement');
 }
 const fields=['game','drawDate','modality','selections','complements.elMillon'];
 if(r.drawCode!=null)fields.push('drawCode');
 if(r.amountCents!==null)fields.push('amountCents');
 const evidence=r.evidence;
 for(const f of fields){
  const e=evidence&&Object.prototype.hasOwnProperty.call(evidence,f)?evidence[f]:null;
  if(!e||!['manual','QR','OCR','barras'].includes(e.source)||e.state!=='confirmed')missing.push(f);
 }
 const ok=errors.length===0;
 const combinationCount=ok?(r.modality==='multiple'?choose(a[0].main.length,5)*choose(a[0].extra.length,2):a.length):null;
 return {ok,errors,missing:[...new Set(missing)],combinationCount,ready:ok&&missing.length===0};
}
return Object.freeze({validateReceipt});
});
