'use strict';
function createWalletService(wallet,engine){
 'use strict';
 const pending=message=>({state:'pending',message,components:[]});
 const cents=n=>{if(typeof n!=='number'&&typeof n!=='string'||typeof n==='string'&&!/^\d+(?:\.\d{1,2})?$/.test(n.trim()))return null;const v=Number(n)*100,k=Math.round(v);return Number.isSafeInteger(k)&&k>=0&&Math.abs(v-k)<.00001?k:null;};
 const legacyCost=t=>{const n=cents(t.price);return n===0?null:n;};
 const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const nums=(x,count,min,max,distinct=true)=>{
  const raw=Array.isArray(x)?x:typeof x==='number'&&count===1?[x]:typeof x==='string'&&/^\d{1,2}(?:\s+\d{1,2})*$/.test(x.trim())?x.trim().split(/\s+/):null;
  if(!raw||raw.length!==count||raw.some(v=>!['number','string'].includes(typeof v)||!/^\d{1,2}$/.test(String(v))))throw Error('Números anteriores incompletos');
  const a=raw.map(Number);if(a.some(n=>n<min||n>max)||distinct&&new Set(a).size!==a.length)throw Error('Números anteriores incompatibles');return a;
 };
 function adaptLegacy(t){
  try{
   if(!t||!validDate(t.date))throw Error('Fecha anterior no verificable');
   if(t.modality&&!['simple','several'].includes(t.modality)||t.drawCount!=null&&t.drawCount!==1||t.subscription!=null&&t.subscription!==0||t.drawDates!=null)throw Error('Modalidad o abono anterior requiere revisión');
   const game=t.game==='quintuple_plus'?'quintuple':t.game;
   const entries=Array.isArray(t.entries)&&t.entries.length?t.entries:[t.number];
   if(entries.length>20)throw Error('Demasiadas apuestas anteriores');
   if(t.number!=null&&Array.isArray(t.entries)&&t.entries.length&&!same(t.number,t.entries[0]))throw Error('Primera apuesta anterior incoherente');
   const r={game,drawDate:t.date,drawCode:null,drawCount:1,subscription:0,modality:entries.length===1?'simple':'several',selections:[],amountCents:legacyCost(t),complements:{},evidence:{}};
   const evidence=keys=>{for(const key of keys)r.evidence[key]={source:'manual',state:'confirmed'};};
   const one=()=>{if(entries.length!==1)throw Error('Varias apuestas anteriores requieren revisar sus complementos');};
   const bets=(count,max)=>entries.map(x=>({main:nums(x,count,1,max),extra:[]}));
   switch(game){
    case 'euromillones':
     one();r.selections=bets(5,50);r.selections[0].extra=nums(t.extra,2,1,12);
     if(t.entryStars!=null&&(!Array.isArray(t.entryStars)||t.entryStars.length!==1||!same(nums(t.entryStars[0],2,1,12).sort(),r.selections[0].extra.slice().sort())))throw Error('Estrellas anteriores contradictorias');
     r.complements.elMillon=typeof t.elMillon==='string'?t.elMillon.trim().toUpperCase():null;
     if(t.source==='qr_user_confirmed'&&t.code){if(!/^\d{1,3}$/.test(String(t.code)))throw Error('Código de sorteo anterior inválido');r.drawCode=String(t.code);}
     evidence(['game','drawDate','modality','selections','complements.elMillon',...(r.drawCode?['drawCode']:[])]);break;
    case 'bonoloto':
     r.selections=bets(6,49);r.complements.reintegro=nums(t.extra,1,0,9)[0];
     evidence(['game','drawDate','modality','selections','complements.reintegro']);break;
    case 'primitiva':
     r.selections=bets(6,49);r.combinationCount=entries.length;r.complements.reintegro=nums(t.extra,1,0,9)[0];r.complements.joker=t.joker==null||t.joker===''?null:String(t.joker);break;
    case 'gordo':case 'eurodreams':
     one();r.selections=bets(game==='gordo'?5:6,game==='gordo'?54:40);r.selections[0].extra=nums(t.extra,1,game==='gordo'?0:1,game==='gordo'?9:5);r.combinationCount=1;break;
    case 'quiniela':
     r.modality='several';r.columns=entries.map(x=>{if(typeof x!=='string'||!/^[1X2]{14}$/.test(x))throw Error('Pronósticos anteriores incompletos');return [...x];});
     if(typeof t.extra!=='string'||!/^[012M]-[012M]$/.test(t.extra))throw Error('Pleno anterior incompleto');
     r.pleno=t.extra.split('-');
     if(t.elige8!=null&&!Array.isArray(t.elige8))throw Error('Elige8 anterior inválido');
     r.elige=t.elige8==null?null:t.elige8.map(n=>{if(!Number.isInteger(n)||n<0||n>13)throw Error('Elige8 anterior inválido');return n+1;});
     r.marked=[];r.conditions={};r.jornada='';r.season='';break;
    case 'quinigol':
     r.modality='simple';r.columns=entries.map(x=>{if(typeof x!=='string')throw Error('Marcadores anteriores incompletos');const s=x.split(/\s*,\s*/);if(s.length!==6||s.some(v=>!/^[012M]-[012M]$/.test(v)))throw Error('Marcadores anteriores incompletos');return s.map(v=>[v.replace('-','')]);});r.jornada='';r.season='';break;
    case 'lototurf':
     one();r.selections=bets(6,31);r.selections[0].extra=nums(t.horse??t.extra,1,1,12);if(t.horse!=null&&t.extra!=null&&!same(r.selections[0].extra,nums(t.extra,1,1,12)))throw Error('Caballo anterior contradictorio');r.combinationCount=1;r.complements.reintegro=nums(t.reintegro,1,0,9)[0];break;
    case 'quintuple':
     one();{const p=nums(entries[0],6,1,20,false);if(t.racePicks!=null&&!same(p,nums(t.racePicks,6,1,20,false)))throw Error('Dorsales anteriores contradictorios');if(t.extra!=null&&t.extra!==''&&nums(t.extra,1,1,20)[0]!==p[5])throw Error('Segundo caballo contradictorio');r.picks=p.map(n=>[n]);}break;
    case 'loteria_nacional':
     one();if(typeof t.number!=='string'||!/^\d{5}$/.test(t.number))throw Error('Número de décimo anterior incompleto');
     r.number=t.number;r.series=t.series==null||t.series===''?null:Number(t.series);r.fractions=t.fraction==null||t.fraction===''?null:nums(t.fraction,1,1,10);r.fractionCount=1;r.productId=null;break;
    default:throw Error('Juego anterior no admitido');
   }
   if(r.amountCents!==null)evidence(['amountCents']);
   const v=engine.validate(r);
   if(!v.ready)return {ready:false,receipt:r,message:'Revisar datos anteriores: '+[...(v.errors||[]),...(v.missing||[])].join('; ')};
   return {ready:true,receipt:r};
  }catch(e){return {ready:false,receipt:null,message:e.message||'Datos anteriores incompatibles'};}
 }
 function make({id,receipt,origin,createdAt}){
  const r={...receipt};
  if(r.game==='loteria_nacional'&&r.modality==null)r.modality='simple';
  const validation=engine.validate(r);
  if(!validation.ready)throw Error('Revisa el resguardo antes de guardar');
  return wallet.makeReceipt({id,receipt:r,validation,drawDates:engine.dates(r),price:engine.price(r),origin,createdAt});
 }
 function checkRecord(record){
  try{
   if(record.kind==='legacy'){
    const a=adaptLegacy(record.original);
    return a.ready?engine.check(a.receipt):pending(a.message);
   }
   if(record.kind==='receipt'&&record.schemaVersion===1){
    const dates=engine.dates(record.receipt);
    if(record.drawDates!==null&&!same(record.drawDates,dates))return pending('El calendario guardado requiere revisión.');
    return engine.check(record.receipt);
   }
   return pending('Modelo no compatible.');
  }catch{return pending('No se pudo comprobar el boleto.');}
 }
 // Preserve explicit and previously recorded prices. Resolve only missing modern
 // National prices against the now-available, identity-checked official draw.
 function balancePrice(record){
  if(record.kind==='legacy')return {cents:legacyCost(record.original),source:'legacy'};
  const price=record.price||{};
  if(price.source==='unknown'&&price.cents===null&&record.receipt.game==='loteria_nacional'){
   const current=engine.price(record.receipt);
   if(current.source==='tariff'&&Number.isSafeInteger(current.cents)&&current.cents>0)return current;
  }
  return price;
 }
 const settled=result=>['won','lost','matched_unpaid'].includes(result?.state)&&cents(result.prize)!==null&&!result.partialTotal&&!result.jokerPending&&!result.mainPending&&!result.days?.some(d=>d.state==='pending');
 function addPeriodic(target,record,items){
  for(const item of items||[]){
   const monthly=cents(item.monthly);
   if(monthly!==null&&monthly>0&&Number.isSafeInteger(item.months)&&item.months>0)target.push({recordId:record.id,label:item.label,monthlyCents:monthly,months:item.months});
  }
 }
 function balance(records,period='all',now){
  if(!['all','year','month'].includes(period)||period!=='all'&&!validDate(now))throw Error('Periodo inválido');
  const totals={count:0,spentCents:0,cashPrizesCents:0,netCashCents:0,pending:0,review:0,won:0,lost:0,unpaid:0,missingPrice:0,estimatedPrice:0,undated:0,periodic:[],partialPeriodic:[],partialCashCents:0,provisional:false};
  for(const record of records){
   const legacy=record.kind==='legacy',t=legacy?record.original:record.receipt,date=legacy?t.date:t.drawDate;
   if(!validDate(date)){totals.undated++;if(period!=='all')continue;}
   if(period==='year'&&!date.startsWith(now.slice(0,4))||period==='month'&&!date.startsWith(now.slice(0,7)))continue;
   totals.count++;
   const price=balancePrice(record);
   if(!Number.isSafeInteger(price.cents)||price.cents<=0)totals.missingPrice++;else totals.spentCents+=price.cents;
   if(price.source==='tariff')totals.estimatedPrice++;
   const result=checkRecord(record),cash=cents(result.prize);
   const complete=settled(result);
   if(!complete){
    if(result.state==='review')totals.review++;else totals.pending++;
    for(const day of result.days||[])if(day.state==='won'&&settled(day)){
     totals.partialCashCents+=cents(day.prize);
     addPeriodic(totals.partialPeriodic,record,day.periodic);
    }
    continue;
   }
   if(result.state==='won'){
    totals.won++;totals.cashPrizesCents+=cash;
    addPeriodic(totals.periodic,record,result.periodic);
   }else if(result.state==='lost')totals.lost++;
   else totals.unpaid++;
  }
  if(![totals.spentCents,totals.cashPrizesCents,totals.partialCashCents].every(Number.isSafeInteger))throw Error('Importes del balance fuera de rango');
  totals.netCashCents=totals.cashPrizesCents-totals.spentCents;
  totals.provisional=!!(totals.pending||totals.review||totals.missingPrice||totals.estimatedPrice||totals.undated||totals.periodic.length);
  return totals;
 }
 function exportBackup(w){return {format:'lotoscan-integration-backup',version:1,wallet:JSON.parse(JSON.stringify(w))};}
 function restoreBackup(raw){
  if(raw?.format==='lotoscan-backup')return wallet.fromLegacyBackup(raw);
  if(raw?.format!=='lotoscan-integration-backup'||raw.version!==1)throw Error('Copia no compatible');
  const snapshot=JSON.stringify(raw.wallet);
  return wallet.read({getItem:key=>key===wallet.KEY?snapshot:null}).wallet;
 }
 function mergeBackup(current,raw){
  const incoming=restoreBackup(raw);
  for(const record of incoming.records)if(record.kind==='receipt'){
   if(!engine.validate(record.receipt).ready)throw Error('La copia contiene un resguardo nuevo incompatible. No se ha importado nada.');
   if(record.drawDates!==null&&!same(record.drawDates,engine.dates(record.receipt)))throw Error('La copia contiene un calendario incompatible. No se ha importado nada.');
  }
  return wallet.merge(current,incoming,{legacySnapshot:raw.format==='lotoscan-backup'});
 }
 return Object.freeze({adaptLegacy,make,checkRecord,balance,exportBackup,restoreBackup,mergeBackup});
}
if(typeof module==='object'&&module.exports)module.exports={createWalletService};
else globalThis.LotoScanWalletService=Object.freeze({createWalletService});
