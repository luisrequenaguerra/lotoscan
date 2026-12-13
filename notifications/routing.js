'use strict';
function createRouting(engine){
 const codes=Object.freeze({bonoloto:'BONO',euromillones:'EMIL',primitiva:'LAPR',eurodreams:'EDMS',gordo:'ELGR',quiniela:'LAQU',quinigol:'QGOL',lototurf:'LOTU',quintuple:'QUPL',loteria_nacional:'LNAC'});
 const sports=c=>c==='LAQU'||c==='QGOL';
 const date=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 const round=r=>typeof r==='string'&&/^\d{1,3}$/.test(r)&&Number(r)>0;
 const season=s=>typeof s==='string'&&/^\d{4}-\d{4}$/.test(s)&&Number(s.slice(5))===Number(s.slice(0,4))+1;
 const dateKey=(code,d)=>code+':date:'+d;
 const roundKey=(code,s,r)=>code+':round:'+s+':'+Number(r);
 function ticketKeys(record){
  try{
   if(record?.kind!=='receipt'||record.schemaVersion!==1||!engine.validate(record.receipt).ready)return [];
   const r=record.receipt,code=Object.hasOwn(codes,r.game)?codes[r.game]:null,dates=engine.dates(r);
   if(!code||!Array.isArray(dates)||!dates.length||dates.length>31||!dates.every(date)||new Set(dates).size!==dates.length)return [];
   if(record.drawDates!==null&&JSON.stringify(record.drawDates)!==JSON.stringify(dates))return [];
   if(sports(code)&&(r.jornada||r.season)){
    if(!round(r.jornada)||!season(r.season))return [];
    return [roundKey(code,r.season,r.jornada)];
   }
   return dates.map(d=>dateKey(code,d));
  }catch{return []}
 }
 // Only for authenticated, validated publication metadata. No settlement implied.
 function publicationKeys(event){
  if(!event||!Object.values(codes).includes(event.code)||!date(event.date)||typeof event.drawId!=='string'||!/^\d{10}$/.test(event.drawId))return [];
  const keys=[dateKey(event.code,event.date)];
  if(sports(event.code)){
   if(!round(event.round)||!season(event.season))return [];
   keys.push(roundKey(event.code,event.season,event.round));
  }
  return keys;
 }
 return Object.freeze({ticketKeys,publicationKeys});
}
module.exports={createRouting};
