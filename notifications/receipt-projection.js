'use strict';
function createProjection(engine){
 const fields=Object.freeze({
  bonoloto:['selections','complements','multipleSize','evidence'],
  euromillones:['selections','complements','evidence'],
  primitiva:['selections','complements','combinationCount'],
  gordo:['selections','combinationCount'],
  eurodreams:['selections','combinationCount'],
  quiniela:['columns','pleno','elige','marked','conditions','jornada','season','evidence'],
  quinigol:['columns','jornada','season','evidence'],
  lototurf:['selections','complements','combinationCount'],
  quintuple:['picks'],
  loteria_nacional:['number','fractionCount','series','fractions','productId','estimatedUnitCents','printedYearDigit','printed','printedDrawId','printedModel']
 });
 const common=['game','drawDate','drawCode','drawCount','subscription','modality','amountCents'];
 const evFields=['game','drawDate','drawCode','modality','selections','complements.reintegro','complements.elMillon','amountCents','jornada'];
 const compFields={bonoloto:['reintegro'],primitiva:['reintegro','joker'],euromillones:['elMillon'],lototurf:['reintegro']};
 const own=(o,k)=>Object.hasOwn(o,k);
 const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
 const str=(s,re)=>typeof s==='string'&&re.test(s);
 const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
 const array=(x,max,fn)=>{if(!Array.isArray(x)||x.length>max||Object.keys(x).length!==x.length||Array.from(x).some(v=>v===undefined))throw Error('Invalid array');return x.map(fn)};
 const numberList=(x,max=20)=>array(x,max,n=>{if(!int(n,0,9999))throw Error('Invalid number');return n});
 const nullable=(v,f)=>v===null?null:f(v);
 const token=(v,re)=>{if(!str(v,re))throw Error('Invalid token');return v};
 const num=(v,min,max)=>{if(!int(v,min,max))throw Error('Invalid integer');return v};
 function copy(k,v,game){
  switch(k){
   case 'game': return token(v,/^[a-z_]{1,24}$/);
   case 'drawDate':return token(v,/^\d{4}-\d{2}-\d{2}$/);
   case 'drawCode':return nullable(v,x=>token(x,/^\d{1,3}$/));
   case 'drawCount':case 'subscription':return num(v,0,31);
   case 'modality':return token(v,/^(simple|several|multiple|reduced|conditioned|teams|scores)$/);
   case 'amountCents':return nullable(v,x=>num(x,0,Number.MAX_SAFE_INTEGER));
   case 'combinationCount':return num(v,1,10000000);
   case 'multipleSize':case 'fractionCount':case 'estimatedUnitCents':case 'printedModel':return nullable(v,x=>num(x,1,10000000));
   case 'series':case 'productId':return nullable(v,x=>num(x,1,9999));
   case 'number':return token(v,/^\d{5}$/);
   case 'printedYearDigit':return token(v,/^\d$/);
   case 'printedDrawId':return nullable(v,x=>token(x,/^\d{10}$/));
   case 'printed':if(typeof v!=='boolean')throw Error('Invalid printed flag');return v;
   case 'jornada':return token(v,/^(?:\d{1,3})?$/);
   case 'season':return token(v,/^(?:\d{4}-\d{4})?$/);
   case 'fractions':case 'elige':return nullable(v,x=>numberList(x));
   case 'marked':return numberList(v);
   case 'picks':return array(v,6,x=>numberList(x));
   case 'pleno':return array(v,2,x=>token(x,/^[012M]{1,4}$/));
   case 'columns':return game==='quiniela'?array(v,8,c=>array(c,14,x=>token(x,/^[1X2]{1,3}$/))):array(v,6,c=>array(c,6,m=>array(m,16,x=>token(x,/^[012M]{2}$/))));
   case 'selections':return array(v,8,x=>{if(!obj(x))throw Error('Invalid selection');return {main:numberList(x.main),extra:numberList(x.extra)}});
   case 'conditions':{
    if(!obj(v))throw Error('Invalid conditions');
    const o={};for(const k of ['V','X','D'])if(own(v,k))o[k]=numberList(v[k]);return o;
   }
   case 'complements':{
    if(!obj(v))throw Error('Invalid complements');
    const o={};for(const f of compFields[game]||[])if(own(v,f)){
     const x=v[f];o[f]=f==='reintegro'?nullable(x,n=>num(n,0,9)):f==='joker'?nullable(x,s=>token(s,/^\d{7}$/)):nullable(x,s=>Array.isArray(s)?array(s,2520,y=>token(y,/^[A-Z]{3}\d{5}$/)):token(s,/^[A-Z]{3}\d{5}$/));
    }return o;
   }
   case 'evidence':{
    if(!obj(v))throw Error('Invalid evidence');
    const o={};for(const f of evFields)if(own(v,f)&&obj(v[f])&&v[f].state==='confirmed'&&['manual','QR','OCR','barras'].includes(v[f].source))o[f]={source:v[f].source,state:'confirmed'};
    return o;
   }
   default:throw Error('Unsupported field');
  }
 }
 function project(record){
  try{
   if(!obj(record)||record.kind!=='receipt'||record.schemaVersion!==1||!obj(record.receipt))return null;
   const r=record.receipt;
   if(!own(fields,r.game)||!engine.validate(r).ready)return null;
   const dates=engine.dates(r);
   if(!Array.isArray(dates)||!dates.length||dates.length>31||new Set(dates).size!==dates.length)return null;
   if(record.drawDates!==null&&JSON.stringify(record.drawDates)!==JSON.stringify(dates))return null;
   const receipt={};
   for(const k of [...common,...fields[r.game]])if(own(r,k))receipt[k]=copy(k,r[k],r.game);
   if(!engine.validate(receipt).ready||JSON.stringify(engine.dates(receipt))!==JSON.stringify(dates))return null;
   const projected={kind:'receipt',schemaVersion:1,receipt,drawDates:dates.map(d=>token(d,/^\d{4}-\d{2}-\d{2}$/))};
   // Keep bounded to the current encrypted envelope; unsupported large valid tickets remain local.
   if(JSON.stringify(projected).length>15000)return null;
   return projected;
  }catch{return null}
 }
 return Object.freeze({project});
}
module.exports={createProjection};
