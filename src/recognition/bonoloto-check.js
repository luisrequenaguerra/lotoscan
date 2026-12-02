/* Puente experimental: categorías delegadas al motor existente; reintegro unitario agrupado. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./bonoloto-receipt.js'):root.LotoScanBonolotoReceipt);if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanBonolotoCheck=api;})(typeof globalThis!=='undefined'?globalThis:this,function(model){
'use strict';
const {validateBonoloto}=model;
function check(r,officialCheck){
 const pending=message=>({state:'pending',message,receiptVerified:false});
 if(!validateBonoloto(r).ready)return pending('Revisa y confirma todos los datos del resguardo.');
 if(r.drawDate<'2026-01-01'||r.drawDate>'2026-12-31')return pending('Tarifa del sorteo fuera de la cobertura experimental.');
 if(typeof officialCheck!=='function')return pending('Motor de premios no disponible.');
 const components=[];let refundCount=0,totalCents=0;
 const toCents=amount=>typeof amount==='number'&&Number.isFinite(amount)&&amount>=0&&Number.isSafeInteger(Math.round(amount*100))&&Math.abs(amount*100-Math.round(amount*100))<.00001?Math.round(amount*100):null;
 try{
  for(const [i,s] of r.selections.entries()){
   const result=officialCheck({game:'bonoloto',date:r.drawDate,entries:[s.main.slice()],extra:String(r.complements.reintegro),modality:'simple'});
   if(!result||!['won','lost','matched_unpaid'].includes(result.state))return pending(result?.message||'Escrutinio incompleto.');
   const cents=toCents(result.prize);if(cents===null||!Array.isArray(result.components))return pending('Importe unitario no válido.');
   if((result.state==='won'&&cents===0)||(result.state!=='won'&&cents!==0))return pending('Estado e importe unitario incoherentes.');
   let sum=0,refunds=0;
   for(const c of result.components){
    const value=toCents(c?.amount);if(value===null||typeof c?.label!=='string')return pending('Desglose unitario no válido.');
    sum+=value;
    if(/^Reintegro\b/i.test(c.label)){
     if(++refunds!==1||value!==50)return pending('Reintegro oficial incoherente con la tarifa por apuesta.');
     refundCount++;
    }else{
     if(!/^Apuesta 1 · /.test(c.label))return pending('Categoría unitaria inesperada.');
     components.push({label:c.label.replace(/^Apuesta 1 · /,'Apuesta '+(i+1)+' · '),amount:value/100});
    }
   }
   if(sum!==cents||(result.state==='lost'&&result.components.length)||(result.state==='matched_unpaid'&&!result.components.length))return pending('Desglose unitario incoherente.');
   totalCents+=cents;
  }
 }catch{return pending('No se ha podido completar la comprobación.');}
 if(refundCount!==0&&refundCount!==2)return pending('Reintegro inconsistente entre las apuestas del resguardo.');
 if(refundCount===2)components.push({label:'Reintegro · resguardo completo',amount:1});
 return {state:totalCents>0?'won':components.length?'matched_unpaid':'lost',prize:totalCents/100,components,receiptVerified:false,grossEstimate:totalCents>0,message:totalCents===0&&components.length?'Coincidencia con categoría sin acertantes registrados. No se asigna importe.':'Calculado con escrutinio oficial SELAE. Reintegro agrupado una vez por resguardo.',source:'SELAE · histórico normalizado'};
}
return Object.freeze({check});
});
