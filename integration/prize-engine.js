/* Extracted from preview-reconocimiento/index.html at 9e420392a937cceffbc48616c401827018ca2848 (v136).
 * Isolated candidate: no DOM, no localStorage, no network. Do not use for production yet.
 * The caller must provide the official repository snapshot and manifest-resolved LNAC records.
 */
'use strict';
function createPrizeEngine({games={},hipica=null,national={},strictHorseEvidence=false}={}){
 // Isolate embedded UMD modules from both Node and browser global state.
 // Their dependencies are embedded in this same scope, not external files.
 const globalThis={},module=undefined;
 // Require provenance, identity and complete normalized issue metadata before settlement.
 const OFFICIAL_DRAWS_UI=Object.create(null);
 for(const code of ['EMIL','BONO','LAPR','ELGR','EDMS','LAQU','QGOL','LOTU','QUPL']){
  const accepted=Object.create(null);
  for(const [date,d] of Object.entries(games?.[code]||{})){
   if(d?.source?.provider==='SELAE'&&d.draw?.date===date&&d.draw?.game_id===code&&/^\d{10}$/.test(String(d.draw.id_sorteo))&&Array.isArray(d.issues)&&d.issues.every(x=>code==='LOTU'&&x==='lototurf_C_R_semantics_pending_validation'))accepted[date]=d;
  }
  OFFICIAL_DRAWS_UI[code]=accepted;
 }
/* Catálogo único de reglas del preview. Desde = inicio de cobertura comprobada,
 no fecha legal de entrada en vigor. Las reglas permanecen como estimación hasta
 revisión o sustitución; añadir una nueva versión conserva las anteriores.
 Revisado 2026-12-03 en las páginas oficiales de SELAE; no consulta automática. */
const LotoScanRules=(()=>{
 const catalog=Object.freeze({
  bonoloto:Object.freeze([{id:'BONO-base-2026',from:'2026-01-01',to:null,unitCents:50,days:[1,2,3,4,5,6,0],source:'https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/jugar-a-bonoloto'}].map(freeze)),
  euromillones:Object.freeze([{id:'EMIL-base-2026',from:'2026-01-01',to:null,unitCents:250,days:[2,5],source:'https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/jugar-a-euromillones'}].map(freeze)),
  primitiva:Object.freeze([{id:'LAPR-base-2026',from:'2026-01-01',to:null,unitCents:100,jokerCents:100,days:[1,4,6],twoWeeks:true,source:'https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/jugar-a-la-primitiva',jokerSource:'https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/como-jugar-a-el-joker'}].map(freeze)),
  quintuple:Object.freeze([{id:'QUPL-base-2026',from:'2026-06-25',to:null,unitCents:100,days:[0,1,2,3,4,5,6],source:'https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/jugar-a-quintuple-plus'}].map(freeze)),
  lototurf:Object.freeze([{id:'LOTU-base-2026',from:'2026-06-25',to:null,unitCents:100,days:[0,1,2,3,4,5,6],source:'https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/jugar-a-lototurf'}].map(freeze)),
  quinigol:Object.freeze([{id:'QGOL-base-2026',from:'2026-01-01',to:null,unitCents:100,days:[0,1,2,3,4,5,6],source:'https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/como-jugar-a-el-quinigol'}].map(freeze)),
  quiniela:Object.freeze([{id:'LAQU-base-2026',from:'2026-01-01',to:null,unitCents:75,eligeCents:50,days:[0,1,2,3,4,5,6],source:'https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/como-jugar-a-la-quiniela'}].map(freeze)),
  gordo:Object.freeze([{id:'ELGR-base-2026',from:'2026-01-01',to:null,unitCents:150,days:[0],twoWeeks:true,source:'https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/como-jugar-a-el-gordo-de-la-primitiva'}].map(freeze)),
  eurodreams:Object.freeze([{id:'EDMS-base-2026',from:'2026-01-01',to:null,unitCents:250,days:[1,4],twoWeeks:true,source:'https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/como-jugar-a-eurodreams'}].map(freeze))
 });
 function freeze(rule){return Object.freeze({...rule,days:Object.freeze(rule.days.slice())});}
 function dateOf(iso){if(typeof iso!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(iso))return null;const date=new Date(iso+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===iso?date:null;}
 function at(game,iso,source=catalog){
  if(!dateOf(iso))return null;
  let latest=null;
  for(const rule of source[game]||[]){if(rule.from<=iso&&(!latest||rule.from>latest.from))latest=rule;}
  return latest&&(!latest.to||iso<=latest.to)?latest:null;
 }
 // Only for the manual date picker, preserve the ability to enter older dates.
 // A pre-baseline calendar selection is not evidence that the historical rule applied.
 function pickerDays(game,iso){return (at(game,iso)||((catalog[game]||[]).find(rule=>iso<rule.from)))?.days||[];}
 function passDays(game,iso,subscription,source=catalog){
  const first=dateOf(iso),rule=at(game,iso,source);
  if(!first||!rule||!rule.days.includes(first.getUTCDay()))return null;
  if(subscription===0)return [iso];
  if(game==='eurodreams'&&subscription===1&&first.getUTCDay()!==1)return null;
  if(subscription!==1&&!(subscription===2&&rule.twoWeeks===true))return null;
  const last=(7-first.getUTCDay())%7+(subscription===2?7:0),dates=[];
  for(let offset=0;offset<=last;offset++){
   const d=new Date(first.getTime()+offset*86400000),date=d.toISOString().slice(0,10),current=at(game,date,source);
   // Do not assume a receipt spanning a change has the same schedule or tariff.
   if(!current||current.id!==rule.id)return null;
   if(rule.days.includes(d.getUTCDay()))dates.push(date);
  }
  return dates;
 }
 function passPrice(game,dates,count,joker=false,source=catalog){
  if(!Array.isArray(dates)||!dates.length||!Number.isSafeInteger(count)||count<1)return null;
  const rule=at(game,dates[0],source);
  if(!rule||dates.some(d=>at(game,d,source)?.id!==rule.id)||!Number.isSafeInteger(rule.unitCents)||rule.unitCents<=0||joker&&(!Number.isSafeInteger(rule.jokerCents)||rule.jokerCents<0))return null;
  const cents=dates.length*(count*rule.unitCents+(joker?rule.jokerCents:0));
  return Number.isSafeInteger(cents)?{cents,source:'tariff',rateId:rule.id}:null;
 }
 return Object.freeze({catalog,at,dateOf,pickerDays,passDays,passPrice});
})();
;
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
 if(!['simple','several','multiple'].includes(r.modality)||(r.drawCount??1)!==1)errors.push('modality');
 const a=r.selections;
 if(!Array.isArray(a)||!a.length)errors.push('selections');
 else {
  if(r.modality==='several' ? a.length<2||a.length>5 : a.length!==1)errors.push('selectionCount');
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
  if(r.modality==='simple'){
   if(c.elMillon==null)missing.push('elMillon');
   else if(typeof c.elMillon!=='string'||!/^[A-Z]{3}[0-9]{5}$/.test(c.elMillon))errors.push('elMillon');
  }else{
   const codes=c.elMillon,expected=errors.length===0?(r.modality==='multiple'?choose(a[0].main.length,5)*choose(a[0].extra.length,2):a.length):null;
   if(!Array.isArray(codes)||codes.some(x=>typeof x!=='string'||!/^[A-Z]{3}[0-9]{5}$/.test(x))||new Set(codes).size!==codes.length||(expected!==null&&codes.length>expected))errors.push('elMillon');
   else if(expected===null||codes.length<expected)missing.push('elMillon');
  }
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
;
/* Instantánea del motor experimental validado: 9f75891. */
function reviewNumbers062(v,count,max){
 const a=Array.isArray(v)?v.map(Number):String(v??'').match(/\d+/g)?.map(Number)||[];
 return a.length===count&&new Set(a).size===count&&a.every(n=>Number.isInteger(n)&&n>=1&&n<=max)?a:null;
}
function ticketEntries(t){return Array.isArray(t.entries)&&t.entries.length?t.entries:[t.number].filter(Boolean)}
function officialUiCheck(t){
// Validate the normalized official result before any prize calculation.
function officialUiIntegrity(draw,game,t){
 const counts={BONO:6,LAPR:7,EMIL:13,ELGR:9,EDMS:6,LAQU:6,QGOL:5,LOTU:8,QUPL:5};
 const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
 const unique=(v,count,max)=>Array.isArray(v)&&v.length===count&&new Set(v).size===count&&v.every(n=>integer(n,1,max));
 const amount=r=>r&&/^[0-9]+(?:\.[0-9]+)?$/.test(String(r.amount_eur))&&Number.isFinite(Number(r.amount_eur));
 const rowsValid=(product,count)=>{
  if(!Array.isArray(draw.prizes)||draw.prizes.some(r=>!r||typeof r!=='object'))return false;
  const rows=draw.prizes.filter(r=>r.product===product);
  if(rows.length!==count)return false;
  return rows.every((r,i)=>{
   const code=r.category_code==null&&['EMIL','EDMS'].includes(product)?Number(String(r.category_label??'').trim().match(/^(\d+)ª/)?.[1]):Number(r.category_code);
   return code===i+1&&amount(r);
  });
 };
 if(!rowsValid(game,counts[game]))return 'Escrutinio oficial incompleto o categorías inválidas, duplicadas o desordenadas.';
 const r=draw.result||{};
 if(['BONO','LAPR','EMIL'].includes(game)){
  if(!unique(r.numbers,game==='EMIL'?5:6,game==='EMIL'?50:49))return 'Combinación oficial inválida o incompleta.';
  if(game==='EMIL'){
   if(!unique(r.stars,2,12))return 'Estrellas oficiales inválidas o incompletas.';
  }else if(!integer(r.complementary,1,49)||r.numbers.includes(r.complementary)||!integer(r.reintegro,0,9))return 'Complementario o reintegro oficial inválido.';
 }
 if(game!=='QUPL'&&!ticketEntries(t).length)return 'No hay apuestas válidas para comprobar.';
 if(game==='LAPR'&&t.joker&&!rowsValid('JOKER',7))return 'Escrutinio Joker incompleto o inválido.';
 if(game==='EMIL'&&t.elMillon&&!rowsValid('EL_MILLON',1))return 'Escrutinio El Millón incompleto o inválido.';
 if(game==='LAQU'&&t.elige8!=null&&!rowsValid('ELIGE8',1))return 'Escrutinio Elige8 incompleto o inválido.';
 return null;
}

 const zero=(row)=>row&&row.amount_eur!=null&&/^[0-9]+(?:\.[0-9]+)?$/.test(String(row.amount_eur))&&Number(row.amount_eur)===0&&String(row.winners)==='0';
 const noAward=components=>({state:'matched_unpaid',prize:0,components,receiptVerified:false,category:'Categoría sin acertantes registrados',message:'La combinación coincide con una categoría ganadora, pero SELAE registra cero acertantes y no asigna importe. La coincidencia no acredita derecho de cobro.',source:'SELAE · histórico normalizado'});
 const game={bonoloto:'BONO',primitiva:'LAPR',euromillones:'EMIL',gordo:'ELGR',eurodreams:'EDMS',quiniela:'LAQU',quinigol:'QGOL',lototurf:'LOTU',quintuple_plus:'QUPL',quintuple:'QUPL'}[t.game];
 if(!game)return null;
 if(!t.date)return {state:'pending',message:'Indica la fecha del sorteo.'};
 const draw=OFFICIAL_DRAWS_UI[game]?.[t.date];
 if(!draw)return {state:'pending',message:'No hay escrutinio oficial normalizado disponible para esta fecha. No se atribuye premio ni ausencia de premio.'};
 const integrityIssue=officialUiIntegrity(draw,game,t);
 if(integrityIssue)return {state:'pending',message:integrityIssue,source:'SELAE · histórico normalizado'};
 if(game==='ELGR'||game==='EDMS'){
  const count=game==='ELGR'?5:6,max=game==='ELGR'?54:40,extraMax=game==='ELGR'?9:5;
  const winning=draw.result?.numbers,extraWinner=game==='ELGR'?draw.result?.key_number:draw.result?.dream;
  const pending=message=>({state:'pending',message,source:'SELAE · histórico normalizado'});
  if(!Array.isArray(winning)||winning.length!==count||new Set(winning).size!==count||
    winning.some(n=>!Number.isInteger(n)||n<1||n>max)||
    !Number.isInteger(extraWinner)||extraWinner<(game==='ELGR'?0:1)||extraWinner>extraMax||
    !Array.isArray(draw.prizes)||draw.prizes.length<(game==='ELGR'?9:6))
    return pending('Resultado oficial incompleto: combinación, número especial o escrutinio pendiente.');
  const extra=game==='ELGR'&&/^[0-9]$/.test(String(t.extra??'').trim())?[Number(t.extra)]:reviewNumbers062(t.extra,1,extraMax);
  if(!extra)return pending('Indica el '+(game==='ELGR'?'número clave':'número sueño')+' del resguardo.');
  const entries=ticketEntries(t);
  if(!entries.length)return pending('No hay apuestas válidas para comprobar.');
  const rows=draw.prizes.filter(r=>r.product===game);
  if(rows.length<(game==='ELGR'?9:6))return pending('Escrutinio oficial incompleto.');
  const components=[];
  for(let i=0;i<entries.length;i++){
    const nums=reviewNumbers062(entries[i],count,max);
    if(!nums)return pending('Apuesta '+(i+1)+' incompleta o con números no válidos.');
    const hits=nums.filter(n=>winning.includes(n)).length;
    const special=extra[0]===extraWinner;
    let category=null;
    if(game==='ELGR'){
      category=hits===5?(special?1:2):hits===4?(special?3:4):
        hits===3?(special?5:6):hits===2?(special?7:8):special?9:null;
    }else{
      category=hits===6?(special?1:2):hits===5?3:hits===4?4:hits===3?5:hits===2?6:null;
    }
    if(category===null)continue;
    const row=rows.find((r,j)=>Number(r.category_code??(j+1))===category);
    if(game==='EDMS'&&category===1&&!zero(row))return pending('EuroDreams: primera categoría con premio periódico; no se puede representar como importe único. Consulta las condiciones oficiales.');
    const amount=row?.amount_eur;
    if(!row||amount===null||amount===undefined||!/^[0-9]+(?:\.[0-9]+)?$/.test(String(amount)))
      return pending('Importe oficial incompleto para la categoría '+category+'.');
    if(Number(amount)===0&&!zero(row))return pending('La categoría '+category+' figura sin premio abonable en el escrutinio; se requiere validación adicional.');
    components.push({label:'Apuesta '+(i+1)+' · '+(row.category_label||'Categoría '+category),amount:Number(amount)});
  }
  const prize=components.reduce((sum,x)=>sum+x.amount,0);
  if(prize===0&&components.length)return noAward(components);
  return {state:prize>0?'won':'lost',prize,components,receiptVerified:false,grossEstimate:prize>0,
    category:prize>0?'Premio bruto orientativo':'Sin premio en categorías ordinarias',
    message:'Comprobado con escrutinio oficial SELAE.',
    source:'SELAE · histórico normalizado'};
 }
 if(game==='LOTU'||game==='QUPL'){
  const pending=message=>({state:'pending',message,source:'SELAE · histórico normalizado'});
  const result=draw.result||{},rows=(draw.prizes||[]).filter(r=>r.product===game);
  const expected=game==='LOTU'?8:5;
  if(rows.length!==expected)return pending('Escrutinio oficial incompleto para las categorías de este juego.');
  const amountFor=category=>{
   const row=rows.find((r,i)=>Number(r.category_code??i+1)===category);
   return row&&/^[0-9]+(?:\.[0-9]+)?$/.test(String(row.amount_eur))?{row,amount:Number(row.amount_eur)}:null;
  };
  if(game==='LOTU'){
   const winning=result.numbers,horse=result.complementary,refund=result.reintegro;
   if(!Array.isArray(winning)||winning.length!==6||new Set(winning).size!==6||
      winning.some(n=>!Number.isInteger(n)||n<1||n>31)||
      !Number.isInteger(horse)||horse<1||!Number.isInteger(refund)||refund<0||refund>9)
     return pending('Resultado Lototurf incompleto: combinación, caballo ganador o reintegro.');
   const entries=ticketEntries(t);
   if(entries.length!==1||t.modality&&t.modality!=='simple')return pending('Solo se comprueban apuestas sencillas de Lototurf.');
   const mine=reviewNumbers062(entries[0],6,31);
   const horseMine=Number(t.horse??t.extra),refundText=String(t.reintegro??'').trim();
   if(!mine||!Number.isInteger(horseMine)||horseMine<1||!/^\d$/.test(refundText))
     return pending('Faltan números, caballo o reintegro del resguardo.');
   const hits=mine.filter(n=>winning.includes(n)).length,horses=horseMine===horse;
   const category=hits===6?(horses?1:2):hits===5?(horses?3:4):
     hits===4?(horses?5:6):hits===3&&horses?7:null;
   const components=[];
   if(category!==null){
    const item=amountFor(category);
    if(!item||(item.amount<=0&&!zero(item.row)))return pending('Premio de categoría '+category+' no liquidado o importe pendiente.');
    components.push({label:item.row.category_label||'Categoría '+category,amount:item.amount});
   }
   if(Number(refundText)===refund){
    const item=amountFor(8);
    if(!item||(item.amount<=0&&!zero(item.row)))return pending('Reintegro coincidente, pero importe oficial pendiente.');
    components.push({label:'Reintegro · importe unitario',amount:item.amount});
   }
   const total=components.reduce((n,c)=>n+c.amount,0);
   if(total===0&&components.length)return noAward(components);
   return {state:total>0?'won':'lost',prize:total,components,grossEstimate:total>0,receiptVerified:false,
    category:total>0?'Premio bruto orientativo':'Sin premio en categorías comprobadas',
    message:'Importe unitario de apuesta sencilla calculado con escrutinio oficial SELAE.',
    source:'SELAE · histórico normalizado'};
  }
  const winners=result.races,second=result.second_fifth_race;
  if(!Array.isArray(winners)||winners.length!==5||winners.some(n=>!Number.isInteger(n)||n<1)||
     !Number.isInteger(second)||second<1||second===winners[4])
    return pending('Resultado Quíntuple Plus incompleto: cinco ganadores o segundo de quinta carrera.');
  const picks=Array.isArray(t.racePicks)?t.racePicks.map(Number):null;
  if(t.modality&&t.modality!=='simple'||!picks||picks.length!==6||
     picks.some(n=>!Number.isInteger(n)||n<1)||picks[4]===picks[5])
    return pending('Solo se comprueban apuestas sencillas con los seis dorsales registrados.');
  const hits=winners.filter((n,i)=>picks[i]===n).length;
  const secondHit=picks[5]===second;
  // El premio especial depende de condiciones adicionales del resguardo.
  if(hits===5&&secondHit){
   const first=amountFor(2);
   if(!first)return pending('Faltan datos oficiales de la primera categoría.');
   if(first.amount===0&&String(first.row.winners)==='0')
    return {state:'matched_unpaid',prize:0,receiptVerified:false,category:'Primera categoría · sin acertantes registrados',
     components:[{label:first.row.category_label||'Primera categoría',amount:0}],
     message:'La combinación coincide con la primera categoría, pero SELAE registra cero acertantes y no asigna importe. La coincidencia no acredita una apuesta válida ni un derecho de cobro. El premio especial se determina por separado.',
     source:'SELAE · histórico normalizado'};
   return pending('Coincidencia de primera categoría: faltan datos para determinar el premio especial.');
  }
  const category=hits===5?3:hits===4?(secondHit?4:5):null;
  if(category===null)return {state:'lost',prize:0,receiptVerified:false,
   message:'Sin coincidencia en las categorías ordinarias de Quíntuple Plus.',
   source:'SELAE · histórico normalizado'};
  const item=amountFor(category);
  if(!item)return pending('Importe oficial no disponible para la categoría '+category+'.');
  if(item.amount===0&&String(item.row.winners)==='0')
   return {state:'matched_unpaid',prize:0,receiptVerified:false,category:'Categoría '+category+' · sin acertantes registrados',
    components:[{label:item.row.category_label||'Categoría '+category,amount:0}],
    message:'La combinación coincide con esta categoría, pero SELAE registra cero acertantes y no asigna importe. La coincidencia no acredita una apuesta válida ni un derecho de cobro.',
    source:'SELAE · histórico normalizado'};
  if(item.amount<=0)return pending('Categoría '+category+' sin importe abonable publicado.');
  return {state:'won',prize:item.amount,grossEstimate:true,receiptVerified:false,
   category:'Premio bruto orientativo',components:[{label:item.row.category_label||'Categoría '+category,amount:item.amount}],
   message:'Importe unitario orientativo; las condiciones especiales se comprueban por separado.',
   source:'SELAE · histórico normalizado'};
 }
 if(game==='LAQU'||game==='QGOL'){
  const pending=message=>({state:'pending',message,source:'SELAE · histórico normalizado'});
  const rows=(draw.prizes||[]).filter(r=>r.product===game);
  const result=draw.result||{};
  const expected=game==='LAQU'?6:5;
  if(rows.length!==expected)return pending('Escrutinio oficial incompleto.');
  const entries=ticketEntries(t);
  if(!entries.length||t.modality&&t.modality!=='simple')
   return pending('Solo se comprueban columnas sencillas completas.');
  const components=[];
  const amountFor=cat=>{
   const row=rows.find((r,i)=>Number(r.category_code??(i+1))===cat);
   return row&&/^[0-9]+(?:\.[0-9]+)?$/.test(String(row.amount_eur))?{row,amount:Number(row.amount_eur)}:null;
  };
  if(game==='LAQU'){
   const signs=result.quiniela_signs,pleno=String(result.pleno_15??'').trim().toUpperCase().replace(/-/g,'');
   if(!Array.isArray(signs)||signs.length!==14||signs.some(x=>!['1','X','2'].includes(String(x).trim().toUpperCase()))||
      !/^[012M]{2}$/.test(pleno))return pending('Signos oficiales o Pleno al 15 incompletos.');
   const minePleno=String(t.extra??'').trim().toUpperCase().replace(/\s|-/g,'');
   if(!/^[012M]{2}$/.test(minePleno))return pending('Pleno al 15 del resguardo no indicado.');
   for(let i=0;i<entries.length;i++){
    const mine=String(entries[i]).trim().toUpperCase().replace(/\s/g,'');
    if(!/^[1X2]{14}$/.test(mine))return pending('Columna '+(i+1)+' incompleta.');
    const hits=[...mine].filter((x,j)=>x===String(signs[j]).trim().toUpperCase()).length;
    const cat=hits===14?(minePleno===pleno?1:2):hits>=10?16-hits:null;
    if(cat===null)continue;
    const item=amountFor(cat);
    if(!item)return pending('Importe de categoría '+cat+' no publicado.');
    if(item.amount===0&&!zero(item.row))return pending('Importe oficial pendiente de la categoría '+cat+'.');
    components.push({label:'Columna '+(i+1)+' · '+item.row.category_label,amount:item.amount});
   }
   if(t.elige8!==undefined&&t.elige8!==null){
    const selected=t.elige8,eligible=result.elige8;
    if(!Array.isArray(selected)||selected.length!==8||new Set(selected).size!==8||
       selected.some(i=>!Number.isInteger(i)||i<0||i>13))
     return pending('Elige8: selección de ocho partidos inválida o incompleta.');
    if(!eligible||String(eligible.activo)!=='1')
     return pending('Elige8: modalidad no confirmada como activa en el sorteo.');
    const eligeRows=(draw.prizes||[]).filter(r=>r.product==='ELIGE8');
    if(eligeRows.length!==1||!/^[0-9]+(?:\.[0-9]+)?$/.test(String(eligeRows[0].amount_eur)))
     return pending('Elige8: escrutinio específico oficial no disponible.');
    if(entries.length!==1)return pending('Elige8: no se puede asociar la selección a una columna única.');
    const mine=String(entries[0]).trim().toUpperCase().replace(/\s/g,'');
    const hits=selected.filter(i=>mine[i]===String(signs[i]).trim().toUpperCase()).length;
    if(hits===8){
     const amount=Number(eligeRows[0].amount_eur);
     if(amount<=0&&!zero(eligeRows[0]))return pending('Elige8: ocho aciertos, pero importe oficial pendiente de liquidación.');
     components.push({label:'Elige8 · ocho aciertos',amount});
    }
   }
  }else{
   const scores=result.quinigol_scores;
   if(!Array.isArray(scores)||scores.length!==6||scores.some(x=>!/^[012M]{2}$/.test(String(x).trim().toUpperCase().replace(/-/g,''))))
    return pending('Marcadores oficiales de Quinigol incompletos.');
   for(let i=0;i<entries.length;i++){
    const mine=String(entries[i]).trim().toUpperCase().split(/\s*,\s*/);
    if(mine.length!==6||mine.some(x=>!/^[012M]-[012M]$/.test(x)))return pending('Columna '+(i+1)+' incompleta.');
    const hits=mine.filter((x,j)=>x.replace('-','')===String(scores[j]).trim().toUpperCase().replace('-','')).length;
    if(hits<2)continue;
    const cat=7-hits,item=amountFor(cat);
    if(!item)return pending('Importe de categoría '+cat+' no publicado.');
    if(item.amount===0&&!zero(item.row))return pending('Importe oficial pendiente de la categoría '+cat+'.');
    components.push({label:'Columna '+(i+1)+' · '+item.row.category_label,amount:item.amount});
   }
  }
  const prize=components.reduce((n,c)=>n+c.amount,0);
  if(prize===0&&components.length)return noAward(components);
  return {state:prize>0?'won':'lost',prize,components,grossEstimate:prize>0,receiptVerified:false,
   category:prize>0?'Premio bruto orientativo':'Sin premio en categorías abonables',
   message:'Importe orientativo de columnas sencillas; modalidades especiales sujetas a sus propias reglas.',
   source:'SELAE · histórico normalizado'};
 }
 if(!['BONO','LAPR','EMIL'].includes(game))return {state:'pending',message:'Resultado oficial SELAE disponible para esta fecha. El cálculo de premios de este juego está en integración; no se atribuye premio ni ausencia de premio.',source:'SELAE · histórico normalizado'};
 const entries=ticketEntries(t),count=game==='EMIL'?5:6,max=game==='EMIL'?50:49;
 const winning=draw.result?.numbers;
 if(!Array.isArray(winning)||winning.length!==count||!Array.isArray(draw.prizes)||!draw.prizes.length)
  return {state:'pending',message:'Resultado oficial incompleto. Falta combinación o escrutinio.'};
 const components=[],issues=[];
 // Las estrellas por combinación son opcionales para resguardos antiguos, pero si se proporcionan deben ser completas.
 const perEntryStars=game==='EMIL'&&Object.prototype.hasOwnProperty.call(t,'entryStars');
 if(perEntryStars&&(!Array.isArray(t.entryStars)||t.entryStars.length!==entries.length||
   !t.entryStars.every(stars=>reviewNumbers062(stars,2,12))))return {state:'pending',message:'Estrellas individuales incompletas o inválidas.'};
 const rows=draw.prizes.filter(r=>r.product===game);
 const categoryFor=(hits,starHits,comp,rein)=>{
  if(game==='BONO')return hits===6?1:hits===5?(comp?2:3):hits===4?4:hits===3?5:null;
  if(game==='LAPR')return hits===6?(rein?1:2):hits===5?(comp?3:4):hits===4?5:hits===3?6:null;
  const cats={'5,2':1,'5,1':2,'5,0':3,'4,2':4,'4,1':5,'3,2':6,'4,0':7,'2,2':8,'3,1':9,'3,0':10,'1,2':11,'2,1':12,'2,0':13};
  return cats[hits+','+starHits]??null;
 };
 for(let i=0;i<entries.length;i++){
  const nums=reviewNumbers062(entries[i],count,max);
  if(!nums){issues.push('Apuesta '+(i+1)+' incompleta');continue}
  const hits=nums.filter(n=>winning.includes(n)).length;
  let starHits=0;
  if(game==='EMIL'){
   const stars=reviewNumbers062(perEntryStars?t.entryStars[i]:t.extra,2,12);
   if(!stars||!Array.isArray(draw.result.stars)||draw.result.stars.length!==2){issues.push('Estrellas no verificadas');continue}
   starHits=stars.filter(n=>draw.result.stars.includes(n)).length;
  }
  const refund=game!=='EMIL'&&/^(?:[0-9]|0[0-9])$/.test(String(t.extra??'').trim())&&Number(t.extra)===draw.result.reintegro;
  const cat=categoryFor(hits,starHits,hits===5&&nums.includes(draw.result.complementary),refund);
  if(cat==null)continue;
  const row=rows.find((r,idx)=>Number(r.category_code??(idx+1))===cat);
  const amount=row?.amount_eur;
  if(amount==null||!/^[0-9]+(?:\.[0-9]+)?$/.test(String(amount))){issues.push('Escrutinio incompleto en apuesta '+(i+1));continue}
  if(Number(amount)===0&&!zero(row)){issues.push('Importe oficial pendiente en apuesta '+(i+1));continue}
  components.push({label:'Apuesta '+(i+1)+' · '+(row.category_label||'Categoría '+cat),amount:Number(amount)});
  // SELAE norma 40ª (junio 2022): Especial and first category are cumulative.
  if(game==='LAPR'&&cat===1){
   const first=rows.find(r=>Number(r.category_code)===2),firstAmount=Number(first?.amount_eur);
   const validWinners=r=>/^\d+$/.test(String(r?.winners));
   if(!first||!Number.isFinite(firstAmount)||firstAmount<0||
      !validWinners(row)||!validWinners(first)||
      (Number(amount)>0)!==(Number(row.winners)>0)||
      (firstAmount>0)!==(Number(first.winners)>0)||
      Number(first.winners)<Number(row.winners)){
    issues.push('Categoría especial: escrutinio de primera categoría incoherente o incompleto');continue;
   }
   components.push({label:'Apuesta '+(i+1)+' · '+(first.category_label||'1ª (6 Aciertos)'),amount:firstAmount});
  }
 }
 // No sumar complementarios sin la información de participación del resguardo.
 if(game!=='EMIL'){
  if(!/^(?:[0-9]|0[0-9])$/.test(String(t.extra??'').trim()))issues.push('Reintegro no indicado');
  else if(draw.result.reintegro==null)issues.push('Resultado oficial del reintegro no disponible');
  else if(Number(t.extra)===draw.result.reintegro){
   const refundRows=rows.filter(r=>/reintegro/i.test(String(r.category_label||'')));
   const amount=Number(refundRows[0]?.amount_eur);
   if(refundRows.length!==1||!Number.isFinite(amount)||amount<0)issues.push('Reintegro: escrutinio incompleto');
   else if(amount===0&&!zero(refundRows[0]))issues.push('Reintegro: importe oficial pendiente');
   else if(entries.length!==1)issues.push('Reintegro: varias apuestas; multiplicidad pendiente');
   else {
    components.push({label:'Reintegro · apuesta simple (importe unitario)',amount});
    // El importe unitario del reintegro ya está determinado para una apuesta sencilla.
   }
  }
 }
 if(game==='LAPR'&&t.joker){
  const code=String(t.joker).trim(),rawWinner=draw.result?.joker?.combinacion;
  const winner=rawWinner==null?'':String(rawWinner).padStart(7,'0');
  if(!/^[0-9]{7}$/.test(code)||!/^[0-9]{7}$/.test(winner))issues.push('Joker: código o resultado incompleto');
  else{
   let prefix=0,suffix=0;
   if(code===winner)prefix=7;
   else{
    while(prefix<7&&code[prefix]===winner[prefix])prefix++;
    while(suffix<7&&code[6-suffix]===winner[6-suffix])suffix++;
   }
   // Anexo II Joker: importes acumulados, NO sumar dos categorías.
   const cumulative={'7,0':1000000,'6,0':10000,'0,6':10000,
    '5,1':1001,'5,0':1000,'1,5':1001,'0,5':1000,
    '4,2':305,'4,1':301,'4,0':300,'2,4':305,'1,4':301,'0,4':300,
    '3,3':100,'3,2':55,'3,1':51,'3,0':50,'2,3':55,'1,3':51,'0,3':50,
    '2,2':10,'2,1':6,'2,0':5,'1,2':6,'0,2':5,
    '1,1':2,'1,0':1,'0,1':1};
   const amount=cumulative[prefix+','+suffix];
   if(amount===undefined){
    if(prefix!==0||suffix!==0)issues.push('Joker: patrón no reconocido');
   }else{
    const category=prefix===7?1:8-Math.max(prefix,suffix);
    const row=draw.prizes.find(r=>r.product==='JOKER'&&Number(r.category_code)===category);
    if(zero(row))components.push({label:'Joker · categoría sin acertantes',amount:0});
    else if(!row||!Number.isFinite(Number(row.amount_eur))||Number(row.amount_eur)<=0)
     issues.push('Escrutinio Joker incompleto');
    else components.push({label:'Joker · '+prefix+' primeras / '+suffix+' últimas · acumulado',amount});
   }
   // El código Joker se contrasta con el resultado oficial; no requiere autenticar el resguardo para calcular coincidencias.
  }
 }
 if(game==='EMIL'){
  const code=String(t.elMillon??'').trim().toUpperCase();
  const winning=String(draw.result?.millon?.combinacion??'').trim().toUpperCase();
  if(!/^[A-Z]{3}[0-9]{5}$/.test(code))issues.push('El Millón: código del resguardo ausente o inválido');
  else if(!/^[A-Z]{3}[0-9]{5}$/.test(winning))issues.push('El Millón: resultado oficial no disponible');
  else if(code===winning){
   const row=draw.prizes.find(r=>r.product==='EL_MILLON'&&Number(r.category_code)===1);
   const amount=Number(row?.amount_eur);
   if(zero(row))components.push({label:'El Millón · código coincidente',amount:0});
   else if(!row||!Number.isFinite(amount)||amount<=0)issues.push('El Millón: escrutinio incompleto');
   else components.push({label:'El Millón · código coincidente',amount});
  }
  // La autenticidad del resguardo se advierte por separado: no bloquea el resultado calculado.
 }
 // Norma 9ª: reintegro del resguardo independiente de las categorías de las apuestas; se agrupa una vez en el adaptador.
 const partial=components.reduce((n,x)=>n+x.amount,0);
 // Sin incidencias de cálculo: no confundir falta de autenticación con resultado pendiente.
 if(issues.length){
  const winning=components.some(x=>Number(x.amount)>0);
  const calculationIssues=issues;
  const complete=winning&&calculationIssues.length===0;
  return {state:complete?'won':winning?'candidate':'pending',components,
   prize:complete?components.reduce((sum,x)=>sum+Number(x.amount),0):undefined,
   grossEstimate:complete,receiptVerified:false,
   message:complete?'Premio bruto orientativo calculado con los resultados SELAE.':
    'Resultado parcialmente calculado: '+[...new Set(calculationIssues.length?calculationIssues:issues)].join('; ')+'. No se muestra un total sin datos suficientes.',
   source:'SELAE · histórico normalizado'};
 }
 if(partial===0&&components.length)return noAward(components);
 return {state:partial>0?'won':'lost',prize:partial,grossEstimate:partial>0,receiptVerified:false,category:partial>0?'Premio bruto orientativo':'Sin premio ordinario',components,message:'Comprobado con resultados oficiales de SELAE.',source:'SELAE · histórico normalizado'};
}
;
/* Adaptador de combinaciones ordinarias. No calcula premios ni certifica modalidades SELAE. */
(function(root,factory){const api=factory(root.LotoScanReceipt);if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanEuromillonesEntries=api;})(typeof globalThis!=='undefined'?globalThis:this,function(receipt){
'use strict';
function combinations(values,k){const out=[];function visit(start,chosen){if(chosen.length===k){out.push(chosen);return;}for(let i=start;i<=values.length-(k-chosen.length);i++)visit(i+1,[...chosen,values[i]]);}visit(0,[]);return out;}
function expand(r){
 const v=receipt.validateReceipt(r);
 if(!v.ready)return {ready:false,errors:v.errors,missing:v.missing,entries:[],elMillon:null};
 const entries=[];
 for(const [index,s] of r.selections.entries()){
  const main=combinations([...s.main].sort((a,b)=>a-b),5),extra=combinations([...s.extra].sort((a,b)=>a-b),2);
  for(const numbers of main)for(const stars of extra)entries.push({selectionIndex:index,main:numbers.slice(),extra:stars.slice()});
 }
 if(entries.length!==v.combinationCount)return {ready:false,errors:['combinationCount'],missing:[],entries:[],elMillon:null};
 return {ready:true,errors:[],missing:[],entries,elMillon:r.complements.elMillon,drawDate:r.drawDate,drawCode:r.drawCode??null,amountCents:r.amountCents};
}
return Object.freeze({expand});
});

/* Puente experimental: reutiliza el motor oficial, sin duplicar categorías ni importes. */
(function(root,factory){const api=factory(root.LotoScanEuromillonesEntries);if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanEuromillonesCheck=api;})(typeof globalThis!=='undefined'?globalThis:this,function(entries){
'use strict';
function check(receipt,officialCheck,draw){
 const expanded=entries.expand(receipt);
 if(!expanded.ready)return {state:'pending',message:'Revisa los datos del resguardo antes de comprobarlo.',errors:expanded.errors,missing:expanded.missing};
 // Norma 2ª de El Millón (abril 2025): un código único por apuesta equivalente.
 // No inferir intervalos de códigos ni vincularlos a filas individuales.
 const advanced=receipt.modality!=='simple';
 if(advanced&&!LotoScanRules.at('euromillones',receipt.drawDate))return {state:'pending',message:'No hay una regla de modalidad avanzada verificada para esta fecha.'};
 const winning=String(draw?.result?.millon?.combinacion??'').trim().toUpperCase();
 if(advanced&&!/^[A-Z]{3}[0-9]{5}$/.test(winning))return {state:'pending',message:'Falta resultado oficial de El Millón.'};
 const codes=advanced?expanded.elMillon:[expanded.elMillon];
 const selected=codes.includes(winning)?winning:codes[0];
 if(typeof officialCheck!=='function')return {state:'pending',message:'Motor de premios no disponible.'};
 const t={game:'euromillones',date:expanded.drawDate,entries:expanded.entries.map(e=>e.main),entryStars:expanded.entries.map(e=>e.extra),extra:expanded.entries[0].extra,elMillon:selected,modality:'simple'};
 try{
  const result=officialCheck(t)||{state:'pending',message:'No hay resultados compatibles.'};
  if(!advanced||!['won','lost','matched_unpaid'].includes(result.state))return result;
  const cents=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))&&Math.abs(n*100-Math.round(n*100))<.00001?Math.round(n*100):null;
  const total=cents(result.prize),groups=new Map(),components=[];let sum=0,millionCount=0;
  if(total===null||!Array.isArray(result.components))throw Error('total');
  for(const item of result.components){
   const value=cents(item.amount);if(value===null||typeof item.label!=='string')throw Error('component');
   sum+=value;
   if(/^El Millón · /.test(item.label)){if(++millionCount>1)throw Error('duplicate million');components.push(item);}
   else {
    const m=item.label.match(/^Apuesta ([0-9]+) · (.+)$/);if(!m||Number(m[1])<1||Number(m[1])>expanded.entries.length)throw Error('category');
    if(receipt.modality==='several')components.push(item);
    else{const g=groups.get(m[2])||{count:0,unit:value};if(g.unit!==value)throw Error('unit');g.count++;groups.set(m[2],g);}
   }
  }
  if(sum!==total||millionCount!==(codes.includes(winning)?1:0))throw Error('inconsistent');
  const grouped=[...groups].map(([label,g])=>({label:g.count+' × '+label,count:g.count,amount:g.count*g.unit/100}));
  return {...result,components:[...grouped,...components]};
 }catch{return {state:'pending',message:'No se ha podido completar la comprobación.'};}
}
return Object.freeze({check});
});
;
/* Experimental: sencillas y múltiples autorizadas, un sorteo. Norma 21ª SELAE (junio 2022), páginas 12–14. Fuente tarifa y reintegro: https://www.loteriasyapuestas.es/es/centro-de-ayuda/como-se-juega/jugar-a-bonoloto */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanBonolotoReceipt=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const MULTIPLE_COUNTS=Object.freeze({5:44,7:7,8:28,9:84,10:210,11:462});
function expandBonoloto(r){
 const v=validateBonoloto(r);if(!v.ready)return null;
 if(r.modality==='several')return r.selections.map(s=>s.main.slice().sort((a,b)=>a-b));
 const main=r.selections[0].main.slice().sort((a,b)=>a-b),out=[];
 if(main.length===5){for(let n=1;n<=49;n++)if(!main.includes(n))out.push([...main,n].sort((a,b)=>a-b));}
 else{
  const visit=(start,chosen)=>{if(chosen.length===6){out.push(chosen);return;}for(let i=start;i<=main.length-(6-chosen.length);i++)visit(i+1,[...chosen,main[i]]);};
  visit(0,[]);
 }
 return out.length===v.combinationCount&&new Set(out.map(s=>s.join(','))).size===out.length?out:null;
}
function validateBonoloto(r){
 const errors=[],missing=[];
 if(!r||typeof r!=='object')return {ok:false,ready:false,errors:['receipt'],missing,combinationCount:null};
 if(r.game!=='bonoloto')errors.push('game');
 const date=typeof r.drawDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.drawDate)?new Date(r.drawDate+'T00:00:00Z'):null;
 if(!date||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==r.drawDate)errors.push('drawDate');
 if(r.drawCode!=null&&(typeof r.drawCode!=='string'||!/^\d{1,3}$/.test(r.drawCode)||Number(r.drawCode)===0))errors.push('drawCode');
 const multiple=r.modality==='multiple';
 if(!['several','multiple'].includes(r.modality)||(r.drawCount??1)!==1)errors.push('modality');
 const a=r.selections;
 if(multiple&&(!Number.isInteger(r.multipleSize)||!Object.prototype.hasOwnProperty.call(MULTIPLE_COUNTS,r.multipleSize)))errors.push('multipleSize');
 if(!Array.isArray(a)||(multiple?a.length!==1:a.length<2||a.length>8))errors.push('selectionCount');
 else a.forEach((s,i)=>{if(!Array.isArray(s?.main)||s.main.length!==(multiple?r.multipleSize:6)||new Set(s.main).size!==s.main.length||s.main.some(n=>!Number.isInteger(n)||n<1||n>49)||!Array.isArray(s.extra)||s.extra.length!==0)errors.push('selection:'+i);});
 if(r.amountCents!==null&&(!Number.isSafeInteger(r.amountCents)||r.amountCents<0))errors.push('amountCents');
 const c=r.complements;
 if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>k!=='reintegro'))errors.push('complements');
 else if(c.reintegro==null)missing.push('reintegro');
 else if(!Number.isInteger(c.reintegro)||c.reintegro<0||c.reintegro>9)errors.push('reintegro');
 const fields=['game','drawDate','modality','selections','complements.reintegro'];
 if(r.drawCode!=null)fields.push('drawCode');if(r.amountCents!==null)fields.push('amountCents');
 for(const field of fields){const e=r.evidence?.[field];if(!e||!['manual','QR','OCR','barras'].includes(e.source)||e.state!=='confirmed')missing.push(field);}
 return {ok:errors.length===0,ready:errors.length===0&&missing.length===0,errors,missing:[...new Set(missing)],combinationCount:errors.length===0?(multiple?MULTIPLE_COUNTS[r.multipleSize]:a.length):null};
}
function price(r){
 const v=validateBonoloto(r);
 const unknown={cents:null,source:'unknown',rateId:null};
 if(!v.ok)return unknown;
 if(r.amountCents!==null)return {cents:r.amountCents,source:'manual',rateId:null};
 return LotoScanRules.passPrice('bonoloto',[r.drawDate],v.combinationCount)||unknown;
}
return Object.freeze({validateBonoloto,price,expandBonoloto,MULTIPLE_COUNTS});
});

/* Puente experimental: categorías delegadas al motor existente; reintegro unitario agrupado. */
(function(root,factory){const api=factory(root.LotoScanBonolotoReceipt);if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanBonolotoCheck=api;})(typeof globalThis!=='undefined'?globalThis:this,function(model){
'use strict';
const {validateBonoloto,expandBonoloto}=model;
function check(r,officialCheck){
 const pending=message=>({state:'pending',message,receiptVerified:false});
 if(!validateBonoloto(r).ready)return pending('Revisa y confirma todos los datos del resguardo.');
 const rule=LotoScanRules.at('bonoloto',r.drawDate);if(!rule)return pending('No hay una regla de reintegro verificada para esta fecha.');
 if(typeof officialCheck!=='function')return pending('Motor de premios no disponible.');
 const rows=expandBonoloto(r);if(!rows)return pending('No se han podido desarrollar las combinaciones.');
 const components=[],groups=new Map();let refundCount=0,totalCents=0;
 const toCents=amount=>typeof amount==='number'&&Number.isFinite(amount)&&amount>=0&&Number.isSafeInteger(Math.round(amount*100))&&Math.abs(amount*100-Math.round(amount*100))<.00001?Math.round(amount*100):null;
 try{
  for(const [i,numbers] of rows.entries()){
   const result=officialCheck({game:'bonoloto',date:r.drawDate,entries:[numbers.slice()],extra:String(r.complements.reintegro),modality:'simple'});
   if(!result||!['won','lost','matched_unpaid'].includes(result.state))return pending(result?.message||'Escrutinio incompleto.');
   const cents=toCents(result.prize);if(cents===null||!Array.isArray(result.components))return pending('Importe unitario no válido.');
   if((result.state==='won'&&cents===0)||(result.state!=='won'&&cents!==0))return pending('Estado e importe unitario incoherentes.');
   let sum=0,refunds=0;
   for(const c of result.components){
    const value=toCents(c?.amount);if(value===null||typeof c?.label!=='string')return pending('Desglose unitario no válido.');
    sum+=value;
    if(/^Reintegro\b/i.test(c.label)){
     if(++refunds!==1||value!==rule.unitCents)return pending('Reintegro oficial incoherente con la tarifa por apuesta.');
     refundCount++;
    }else{
     if(!/^Apuesta 1 · /.test(c.label))return pending('Categoría unitaria inesperada.');
     if(r.modality==='multiple'){
      const label=c.label.replace(/^Apuesta 1 · /,''),g=groups.get(label)||{count:0,unit:value};
      if(g.unit!==value)return pending('Importes inconsistentes dentro de la categoría.');
      g.count++;groups.set(label,g);
     }else components.push({label:c.label.replace(/^Apuesta 1 · /,'Apuesta '+(i+1)+' · '),amount:value/100});
    }
   }
   if(sum!==cents||(result.state==='lost'&&result.components.length)||(result.state==='matched_unpaid'&&!result.components.length))return pending('Desglose unitario incoherente.');
   totalCents+=cents;
  }
 }catch{return pending('No se ha podido completar la comprobación.');}
 if(refundCount!==0&&refundCount!==rows.length)return pending('Reintegro inconsistente entre las apuestas del resguardo.');
 for(const [label,g] of groups)components.push({label:g.count+' × '+label,amount:g.count*g.unit/100,count:g.count});
 if(refundCount===rows.length)components.push({label:'Reintegro · resguardo completo',amount:refundCount*rule.unitCents/100});
 return {state:totalCents>0?'won':components.length?'matched_unpaid':'lost',prize:totalCents/100,components,receiptVerified:false,grossEstimate:totalCents>0,message:totalCents===0&&components.length?'Coincidencia con categoría sin acertantes registrados. No se asigna importe.':'Calculado con escrutinio oficial SELAE. Reintegro agrupado una vez por resguardo.',source:'SELAE · histórico normalizado'};
}
return Object.freeze({check});
});
;
// Calendar resolution and price are independent from the presence of official results.
function resolvePassDates(r,game){
 if(!r||!Number.isSafeInteger(r.drawCount)||r.drawCount<1)return null;
 const dates=LotoScanRules.passDays(game,r.drawDate,r.subscription);
 return dates?.length===r.drawCount?dates:null;
}
function primitivaPassDates(r){return resolvePassDates(r,'primitiva');}
function primitivaQRPrice(r){return LotoScanRules.passPrice('primitiva',primitivaPassDates(r),r.combinationCount,r.complements.joker!==null)?.cents??null;}
function expandPrimitivaRows(r){
 if(r.modality!=='multiple')return r.selections.map(s=>s.main.slice());
 const main=r.selections[0].main.slice(),out=[];
 if(main.length===5){for(let n=1;n<=49;n++)if(!main.includes(n))out.push([...main,n].sort((a,b)=>a-b));}
 else{const visit=(start,chosen)=>{if(chosen.length===6){out.push(chosen);return;}for(let i=start;i<=main.length-(6-chosen.length);i++)visit(i+1,[...chosen,main[i]]);};visit(0,[]);}
 return out.length===r.combinationCount?out:null;
}
function settlePrimitivaPass(r,history,check){
 const dates=primitivaPassDates(r);
 if(!dates)return {state:'pending',days:[],message:'Calendario del abono no verificable. No se asigna un resultado definitivo.'};
 const rows=expandPrimitivaRows(r);
 const days=dates.map(date=>{
  const draw=history?.[date],pending=message=>({date,state:'pending',message,draw});
  if(!draw||draw.issues?.length||draw.draw?.date&&draw.draw.date!==date)return pending('Escrutinio no disponible o incompleto.');
  if(!rows||rows.length!==r.combinationCount)return pending('Combinaciones no verificadas.');
  if(r.complements.joker!==null&&!/^[0-9]{7}$/.test(r.complements.joker))return pending('Código Joker inválido.');
  let cents=0,refundCount=0;const components=[],groups=new Map();
  for(let i=0;i<rows.length;i++){
   // Joker is attached once per receipt, never once per equivalent combination.
   const result=check({game:'primitiva',date,entries:[rows[i]],extra:String(r.complements.reintegro),joker:i===0?r.complements.joker:null,modality:'simple'});
   if(!result||!['won','lost','matched_unpaid'].includes(result.state)||!Number.isFinite(result.prize)||result.prize<0||!Array.isArray(result.components))return pending(result?.message||'Cálculo incompleto.');
   let sum=0;
   for(const c of result.components){
    const v=Math.round(c.amount*100);
    if(!Number.isSafeInteger(v)||v<0||Math.abs(c.amount*100-v)>0.00001||typeof c.label!=='string')return pending('Importe unitario no válido.');
    sum+=v;
    if(/^Reintegro\b/i.test(c.label)){if(v!==LotoScanRules.at('primitiva',date)?.unitCents)return pending('Importe del reintegro no verificado.');refundCount++;}
    else if(/^Joker\b/.test(c.label)){if(i!==0)return pending('Joker duplicado.');components.push(c);}
    else if(/^Apuesta 1 · /.test(c.label)){
     const label=c.label.replace(/^Apuesta 1 · /,'');
     if(r.modality==='multiple'){const g=groups.get(label)||{n:0,cents:v};if(g.cents!==v)return pending('Categoría incoherente.');g.n++;groups.set(label,g);}
     else components.push({label:'Apuesta '+(i+1)+' · '+label,amount:v/100});
    }else return pending('Categoría no reconocida.');
   }
   if(sum!==Math.round(result.prize*100))return pending('Desglose incoherente.');
   cents+=sum;
  }
  if(refundCount!==0&&refundCount!==rows.length)return pending('Reintegro incompleto.');
  if(refundCount)components.push({label:'Reintegro · resguardo',amount:refundCount*LotoScanRules.at('primitiva',date).unitCents/100});
  for(const [label,g] of groups)components.push({label:g.n+' × '+label,amount:g.n*g.cents/100});
  return {date,state:cents>0?'won':components.length?'matched_unpaid':'lost',prize:cents/100,components,draw};
 });
 const complete=days.every(d=>d.state!=='pending');
 if(!complete)return {state:'pending',days,message:'Hay sorteos pendientes. No se atribuye un resultado definitivo al resguardo.'};
 const prize=days.reduce((sum,d)=>sum+Math.round(d.prize*100),0)/100;
 return {state:prize>0?'won':days.some(d=>d.state==='matched_unpaid')?'matched_unpaid':'lost',prize,days,message:'Comprobados todos los sorteos incluidos mediante el histórico SELAE de LotoScan.'};
}
;
// EuroDreams: normas 4, 8, 18 y 25, septiembre 2025. Datos oficiales locales, sin consultas adicionales.
const GORDO_COUNTS=Object.freeze({6:6,7:21,8:56,9:126,10:252,11:462});
function gordoDates(r){return resolvePassDates(r,'gordo');}
function validateGordo(r){
 const errors=[],multiple=r?.modality==='multiple',rows=r?.selections;
 const valid=row=>row&&Array.isArray(row.main)&&Array.isArray(row.extra)&&row.extra.length===1&&Number.isInteger(row.extra[0])&&row.extra[0]>=0&&row.extra[0]<=9&&new Set(row.main).size===row.main.length&&row.main.every(n=>Number.isInteger(n)&&n>=1&&n<=54)&&(multiple?!!GORDO_COUNTS[row.main.length]:row.main.length===5);
 if(!['simple','several','multiple'].includes(r?.modality)||!Array.isArray(rows)||!rows.length||rows.length>6||multiple&&rows.length!==1||r.modality==='simple'&&rows.length!==1||r.modality==='several'&&rows.length<2||!rows.every(valid))errors.push('Completa cinco números y un número clave por apuesta, o una selección múltiple válida.');
 const count=Array.isArray(rows)?multiple?GORDO_COUNTS[rows[0]?.main?.length]:rows.length:null;
 if(!count||r.combinationCount!==count)errors.push('Número de combinaciones incoherente.');
 if(!gordoDates(r))errors.push('Selecciona el domingo y el abono válidos.');
 if(r.amountCents!==null&&(!Number.isSafeInteger(r.amountCents)||r.amountCents<0))errors.push('Introduce un importe válido.');
 return {ready:!errors.length,ok:!errors.length,errors,missing:[],combinationCount:count};
}
function expandGordo(r){
 if(!validateGordo(r).ready)return null;
 if(r.modality!=='multiple')return r.selections;
 const {main,extra}=r.selections[0],out=[];
 const visit=(start,chosen)=>{if(chosen.length===5){out.push({main:chosen,extra:extra.slice()});return;}for(let i=start;i<=main.length-(5-chosen.length);i++)visit(i+1,[...chosen,main[i]]);};visit(0,[]);
 return out.length===r.combinationCount?out:null;
}
function settleGordo(r,history){
 const rows=expandGordo(r),dates=gordoDates(r);
 if(!rows||!dates)return {state:'pending',days:[],message:'Resguardo o calendario no verificable.'};
 const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
 const money=v=>{if(!/^\d+(?:\.\d{1,2})?$/.test(String(v)))return null;const n=Math.round(Number(v)*100);return Number.isSafeInteger(n)?n:null;};
 const days=dates.map(date=>{
  const draw=history?.[date],pending=message=>({date,state:'pending',draw,message}),win=draw?.result;
  if(!draw||draw.issues?.length||draw.draw?.date!==date||draw.draw?.game_id!=='ELGR'||!Array.isArray(win?.numbers)||win.numbers.length!==5||new Set(win.numbers).size!==5||!win.numbers.every(n=>integer(n,1,54))||!integer(win.key_number,0,9)||!Array.isArray(draw.prizes))return pending('Escrutinio no disponible o incompleto.');
  const table=draw.prizes.filter(p=>p?.product==='ELGR');
  if(table.length!==9||table.some((p,i)=>Number(p.category_code)!==i+1||money(p.amount_eur)===null||!/^\d+$/.test(String(p.winners))||(Number(p.winners)>0)!==(Number(p.amount_eur)>0)))return pending('Categorías o importes oficiales incoherentes.');
  const rule=LotoScanRules.at('gordo',date);
  if(!rule||money(table[8].amount_eur)!==rule.unitCents||!/^reintegro/i.test(String(table[8].category_label)))return pending('Reintegro oficial no verificable.');
  const groups=new Map();let refunds=0;
  for(const [i,row] of rows.entries()){
   const hits=row.main.filter(n=>win.numbers.includes(n)).length,key=row.extra[0]===win.key_number;
   if(key)refunds++;
   const code=hits>=2?(5-hits)*2+(key?1:2):null;
   if(code===null)continue;
   const p=table[code-1],id=r.modality==='multiple'?String(code):String(i);
   const g=groups.get(id)||{label:(r.modality==='multiple'?'':'Apuesta '+(i+1)+' · ')+String(p.category_label).trim()+(Number(p.winners)===0?' · sin acertantes registrados':''),count:0,cents:money(p.amount_eur)};
   g.count++;groups.set(id,g);
  }
  const components=[...groups.values()].map(g=>({label:(g.count>1?g.count+' × ':'')+g.label,amount:g.cents*g.count/100,monthly:null,months:null}));
  if(refunds)components.push({label:'Reintegro · '+refunds+' apuesta'+(refunds===1?'':'s'),amount:refunds*rule.unitCents/100,monthly:null,months:null});
  const cents=components.reduce((n,c)=>n+Math.round(c.amount*100),0);
  if(!Number.isSafeInteger(cents))return pending('Importe fuera de rango.');
  return {date,draw,state:cents>0?'won':components.length?'matched_unpaid':'lost',prize:cents/100,periodic:[],components};
 });
 if(days.some(d=>d.state==='pending'))return {state:'pending',days,message:'Hay sorteos pendientes. No se atribuye un resultado definitivo.'};
 const cents=days.reduce((n,d)=>n+Math.round(d.prize*100),0);
 return {state:cents>0?'won':days.some(d=>d.state==='matched_unpaid')?'matched_unpaid':'lost',prize:cents/100,periodic:[],days,message:'Comprobados todos los sorteos con el histórico SELAE. Reintegro acumulado según norma 10ª.'};
}
const DREAM_COUNTS=Object.freeze({5:35,7:7,8:28,9:84,10:210});
function validateDreams(r){
 const errors=[],multiple=r?.modality==='multiple',rows=r?.selections;
 const validNums=(a,n,max)=>Array.isArray(a)&&a.length===n&&new Set(a).size===n&&a.every(v=>Number.isInteger(v)&&v>=1&&v<=max);
 if(!['simple','several','multiple'].includes(r?.modality)||!Array.isArray(rows)||!rows.length||rows.length>6||multiple&&rows.length!==1||r.modality==='simple'&&rows.length!==1||r.modality==='several'&&rows.length<2||rows.some(x=>!x||!validNums(x.main,multiple?x.main?.length:6,40)||!validNums(x.extra,1,5)||multiple&&!DREAM_COUNTS[x.main.length]))errors.push('Completa los números y el sueño de todas las apuestas.');
 const count=Array.isArray(rows)?multiple?DREAM_COUNTS[rows[0]?.main?.length]:rows.length:null;
 if(!count||r.combinationCount!==count)errors.push('Número de combinaciones incoherente.');
 if(!euroDreamsDates(r))errors.push('Selecciona una fecha y un abono válidos. Comprueba los sorteos incluidos.');
 if(r.amountCents!==null&&(!Number.isSafeInteger(r.amountCents)||r.amountCents<0))errors.push('Introduce un importe válido.');
 return {ready:!errors.length,ok:!errors.length,errors,missing:[],combinationCount:count};
}
function expandDreams(r){
 if(!validateDreams(r).ready)return null;
 if(r.modality!=='multiple')return r.selections;
 const {main,extra}=r.selections[0],out=[];
 if(main.length===5){for(let n=1;n<=40;n++)if(!main.includes(n))out.push({main:[...main,n],extra:extra.slice()});}
 else{const visit=(start,chosen)=>{if(chosen.length===6){out.push({main:chosen,extra:extra.slice()});return;}for(let i=start;i<=main.length-(6-chosen.length);i++)visit(i+1,[...chosen,main[i]]);};visit(0,[]);}
 return out.length===r.combinationCount?out:null;
}
function settleDreams(r,history){
 const rows=expandDreams(r),dates=euroDreamsDates(r);
 if(!rows||!dates)return {state:'pending',days:[],message:'Resguardo o calendario no verificable.'};
 const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
 const unique=(v,n,max)=>Array.isArray(v)&&v.length===n&&new Set(v).size===n&&v.every(x=>integer(x,1,max));
 const count=v=>/^\d+$/.test(String(v))&&Number.isSafeInteger(Number(v))?Number(v):null;
 const money=v=>{if(!/^\d+(?:\.\d{1,2})?$/.test(String(v)))return null;const n=Math.round(Number(v)*100);return Number.isSafeInteger(n)?n:null;};
 const days=dates.map(date=>{
  const draw=history?.[date],pending=message=>({date,state:'pending',draw,message});
  if(!draw||draw.issues?.length||draw.draw?.date!==date||draw.draw?.game_id!=='EDMS'||!unique(draw.result?.numbers,6,40)||!integer(draw.result?.dream,1,5)||!Array.isArray(draw.prizes))return pending('Escrutinio no disponible o incompleto.');
  const official=draw.prizes.filter(p=>p?.product==='EDMS');
  if(official.length!==6)return pending('Faltan categorías oficiales.');
  const table=official.map((p,i)=>{
   const labelCode=Number(String(p.category_label??'').trim().match(/^(\d+)ª/)?.[1]),code=p.category_code==null?labelCode:Number(p.category_code);
   const cents=money(p.amount_eur),eu=count(p.winners_europe),es=count(p.winners);
   if(code!==i+1||labelCode!==code||cents===null||eu===null||es===null||es>eu||eu===0&&cents!==0||eu>0&&cents===0)return null;
   let monthly=null,months=null;
   if(eu>0&&code<=2){
    // Norma 8ª.1.bis, septiembre 2025: special monthly awards for 30 years.
    // 50,000 EUR/month confirmed by SELAE's 03/12/2026 press release
    // (18,000,000 EUR unit total). All figures here are cents.
    // Known official rates only; other exceptional terms require verification.
    const limit=code===1?3:12,totals=code===1?[720000000,1080000000,1800000000]:[12000000];
    if(eu<=limit){if(!totals.includes(cents))return null;months=code===1?360:60;monthly=cents/months;if(!Number.isSafeInteger(monthly))return null;}
    else if(!totals.some(t=>Math.abs(t*limit/eu-cents)<=1))return null;
   }
   return {code,cents,eu,monthly,months};
  });
  if(table.some(x=>!x))return pending('Categorías, importes o acertantes europeos incoherentes.');
  const groups=new Map();
  for(const [i,row] of rows.entries()){
   const hits=row.main.filter(n=>draw.result.numbers.includes(n)).length;
   const code=hits===6?(row.extra[0]===draw.result.dream?1:2):hits>=2?8-hits:null;
   if(code===null)continue;
   const t=table[code-1],key=r.modality==='multiple'?String(code):String(i);
   const g=groups.get(key)||{label:r.modality==='multiple'?code+'ª categoría':'Apuesta '+(i+1)+' · '+code+'ª categoría',count:0,...t};g.count++;groups.set(key,g);
  }
  const components=[...groups.values()].map(g=>({label:(g.count>1?g.count+' × ':'')+g.label+(g.eu===0?' · sin acertantes europeos':''),amount:g.monthly===null?g.cents*g.count/100:null,monthly:g.monthly===null?null:g.monthly*g.count/100,months:g.months}));
  const cash=components.reduce((n,c)=>n+Math.round((c.amount??0)*100),0)/100;
  const periodic=components.filter(c=>c.monthly!==null);
  return {date,draw,state:cash>0||periodic.length?'won':components.length?'matched_unpaid':'lost',prize:cash,periodic,components};
 });
 if(days.some(d=>d.state==='pending'))return {state:'pending',days,message:'Hay sorteos pendientes. No se asigna un resultado definitivo.'};
 const prize=days.reduce((n,d)=>n+Math.round(d.prize*100),0)/100,periodic=days.flatMap(d=>d.periodic);
 return {state:prize>0||periodic.length?'won':days.some(d=>d.state==='matched_unpaid')?'matched_unpaid':'lost',prize,periodic,days,message:'Comprobados todos los sorteos con el histórico SELAE de LotoScan. Los premios periódicos se muestran por separado.'};
}
function euroDreamsDates(r){return resolvePassDates(r,'eurodreams');}
function euroDreamsPrice(r){return LotoScanRules.passPrice('eurodreams',euroDreamsDates(r),r.combinationCount)?.cents??null;}
;
// Quiniela: official rules 5,7,8,18–22. Date is not a fixed weekday or inferred jornada.
function qUnique(s,allowed){return typeof s==='string'&&s.length>0&&[...s].every(x=>allowed.includes(x))&&new Set(s).size===s.length;}
function qProduct(values){return values.reduce((n,x)=>n*x.length,1);}
// Norma 23ª B.1–B.6 y 24ª. Official reduction tables; never substitute another system.
const QRED=Object.freeze({
 // Norma 23ª B.4, página 14; 64 columnas oficiales en orden impreso.
 '6,2':{"id":4,"d":["111111111111111X1111111X1XXX11XXXXXXXX1X11X1XXXXXXXXXXXXXXX111XX","1XXX11XX11XXX1111XXXXX11111X111XXX1XX1111111XXX1111XXXXX111XXXXX","111X11X1X1XX111111XX1111X11XXX1XX11X11X1XXXX111XXXXXX111XXXXX1XX","1111X11XXXXX11XX1X1XX1XX111111111XXX1XX11XXX1XX1XX1XX11X11X1XXX1","X1X111X11XXX1XX111X1XX1XXXXX1X1X11XXX1X1111XXX1XX1XX111X11X11X11","11111XXX11X1XXX111111XXXX1X1111XX11XXX1XXX1X11X11XX1X1XX1XXXXX11"],"t":["X21X2111XXX222111X211XXXX21X21X21X21X21X21X2111111XXX222222X2221","XX2221X21X21X21X111X21X211XXX22211111122X21X2222221XXXXXXXX21X21"]},
 // Norma 23ª B.6, página 16; 132 columnas oficiales en orden impreso.
 '11,0':{"id":6,"d":["XXXX11X11XX11X1XX1X1X11XX11XX1XX1111X11X1X1XX1XX11X1111XXX1111111X1XXXXXXX111XXXX1XX11X11X1X1XX1XXXX11X11XX11XX1X1X11X1XX11XX1XX1111","XX11XXX1X1X1X1XX11X11XXX1X11XX11111XXXX11X111X1X1X1X11X11X1X111X11XX1XXX1X1XX1XX1X1X1X1XXX1XX1111XXXXX11XX1X111XX1XX11X1X1X1X111XX11","X1XXXX11X1XX1X111X1XX1XX11X11XX11X11X1X1X1X1X1X1X11X11XX1111X111X1X1XXX1XXXX11XX1XX1X1X1X1X1X1X1XX1XX11XX1XX11X11X1XXX1X11X1XX1111X1","XX1X1X1XXX1X11X1X11XXX11XX11X111XX111X1XXXX111X11X11X1X1X1111XX111XXX11XXXX1X1X1XX1XX1XXX1111X1XXX11XXX1XX11XX111XX1X1XX1X111X1X1X11","X1X1X1XX1X1XXXX111XX1X11X1X11X1X11X11XXX11XX111XX1111X1X11XX11X111XXX1XX11XX1X1XXXX11XXX11XX111XX1XX1X1XX1X1XX1X11XXX1111X1X11X1X1X1","1XXXX11XXX11X11X1XXX11X11X1X11X1X1X1XX11X11X1X11X1X1X111X1X1X11X11XX1XX1X1X1XXX1X1X1XX1X1XX1XX11X1X1X1XX1X1XX1XX111X1XX1XX111XX1111X","1XX11XXX11XXX111XX11XXX111XX111XX11X11XXX111XX111XX11X111XX11X11X1X1XX1XX11XXX1XX11XXX11XXX111XX1XX11XXX11XXX111XX11XXX111XX111XX11X","111XXXXX11111XXXXX11111XXXXX11111XXX11111XXXXX11111XXX11111XXX111X1XXX111XXXXX111XXXXX11111XXXXX111XXXXX11111XXXXX11111XXXXX11111XXX","11111111XXXXXXXXXX1111111111XXXXXXXX1111111111XXXXXXXX11111111XXXX1111XXXXXXXX11111111XXXXXXXXXX11111111XXXXXXXXXX1111111111XXXXXXXX","111111111111111111XXXXXXXXXXXXXXXXXX111111111111111111XXXXXXXXXXXX111111111111XXXXXXXXXXXXXXXXXX111111111111111111XXXXXXXXXXXXXXXXXX","111111111111111111111111111111111111XXXXXXXXXXXXXXXXXXXXXXXXXXXXXX111111111111111111111111111111XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"],"t":[]},
 '0,4':{id:1,d:[],t:['111XXX222','1X21X21X2','1X2X2121X','1X221XX21']},
 '7,0':{id:2,d:['11XXXX11XX11XX11','11XXXX1111XX11XX','11XX11XXXX1111XX','11XX11XX11XXXX11','1X1XX1X11X1X1X1X','1X1X1X1XX1X11X1X','1X1X1X1X1X1XX1X1'],t:[]},
 '3,3':{id:3,d:['111XXXXXX111XXX111111XXX','111111XXXXXXXXXXXX111111','111111XXXXXX111111XXXXXX'],t:['1X2'.repeat(8),'1X2'.repeat(4)+'X2121XX2121X','1X2'.repeat(4)+'21XX2121XX21']},
 '0,8':{id:5,d:[],t:['11X21X2X2','1X122X12X','2111XXX22','1X2121XX2'].map(row=>[...row].map(x=>x.repeat(9)).join('')).concat(['11X21X2X2','12X1X122X','X111222XX','121XX21X2'].map(row=>row.repeat(9)))}
});
function qReduction(r){
 const col=r.columns[0],marked=r.marked||[],d=marked.filter(n=>col[n-1]?.length===2).sort((a,b)=>a-b),t=marked.filter(n=>col[n-1]?.length===3).sort((a,b)=>a-b);
 const def=QRED[d.length+','+t.length];return def?{...def,dPos:d,tPos:t}:null;
}
function qSystemDist(r,win=null){
 const col=r.columns[0],marked=new Set(r.marked||[]),dist=Array(15).fill(0);
 if(r.modality==='reduced'){
  const def=qReduction(r);if(!def)return null;
  const rows=[...def.d,...def.t],positions=[...def.dPos,...def.tPos],size=rows[0].length;
  if(rows.some(row=>row.length!==size)||new Set(Array.from({length:size},(_,i)=>rows.map(row=>row[i]).join(''))).size!==size)return null;
  for(let i=0;i<size;i++){
   let hits=0;for(let j=0;j<positions.length;j++){const n=positions[j]-1,raw=rows[j][i],choice=j<def.d.length?[...'1X2'].filter(x=>col[n].includes(x))[raw==='1'?0:1]:raw;if(win&&choice===win[n])hits++;}
   dist[hits]++;
  }
  for(let i=0;i<14;i++)if(!marked.has(i+1)){const hit=win&&col[i].includes(win[i])?1:0,miss=col[i].length-hit;for(let h=14;h>=0;h--)dist[h]=dist[h]*miss+(h?dist[h-1]*hit:0);}
  return dist;
 }
 if(r.modality==='conditioned'){
  const cond=r.conditions||{};let states=new Map([['0,0,0',1]]);
  for(let i=0;i<14;i++){const next=new Map();for(const [k,n] of states){const [x,d,h]=k.split(',').map(Number);for(const sign of col[i]){const m=marked.has(i+1),nx=x+(m&&sign==='X'?1:0),nd=d+(m&&sign==='2'?1:0),nh=h+(win&&sign===win[i]?1:0),key=nx+','+nd+','+nh;next.set(key,(next.get(key)||0)+n);}}states=next;}
  for(const [k,n] of states){const [x,d,h]=k.split(',').map(Number);if((!cond.V?.length||cond.V.includes(x+d))&&(!cond.X?.length||cond.X.includes(x))&&(!cond.D?.length||cond.D.includes(d)))dist[h]+=n;}
  return dist;
 }
 return null;
}
function validateQuiniela(r){
 const errors=[],cols=r?.columns,multi=['multiple','reduced','conditioned'].includes(r?.modality),system=['reduced','conditioned'].includes(r?.modality),pleno=r?.pleno;
 if(!['multiple','several','reduced','conditioned'].includes(r?.modality)||!Array.isArray(cols)||cols.length<(multi?1:2)||cols.length>(multi?1:8)||cols.some(c=>!Array.isArray(c)||c.length!==14||c.some(v=>!qUnique(v,'1X2')||!multi&&v.length!==1)))errors.push('Completa todos los pronósticos (2–8 columnas sencillas o una múltiple directa).');
 if(!Array.isArray(pleno)||pleno.length!==2||!pleno.every(v=>qUnique(v,'012M')))errors.push('Completa el Pleno al 15.');
 if(!LotoScanRules.dateOf(r?.drawDate)||r.drawCount!==1||r.subscription!==0)errors.push('Indica la fecha de una única jornada.');
 if(r?.elige!==null&&(!Array.isArray(r.elige)||r.elige.length!==8||new Set(r.elige).size!==8||r.elige.some(n=>!Number.isInteger(n)||n<1||n>14)))errors.push('Selecciona exactamente ocho partidos para Elige8.');
 if(r?.jornada&&!/^\d{1,3}$/.test(r.jornada))errors.push('Jornada no válida.');
 if(r?.season&&!/^\d{4}-\d{4}$/.test(r.season))errors.push('Temporada no válida.');
 if(r?.amountCents!==null&&(!Number.isSafeInteger(r.amountCents)||r.amountCents<0))errors.push('Importe no válido.');
 if(system&&!errors.length){
  const marks=r.marked,col=cols[0],c=r.conditions||{};
  if(!Array.isArray(marks)||marks.length<2||new Set(marks).size!==marks.length||marks.some(n=>!Number.isInteger(n)||n<1||n>14||col[n-1].length<2))errors.push('Marca los partidos múltiples incluidos en el sistema.');
  else if(r.modality==='reduced'&&!qReduction(r))errors.push('Reducción no admitida: verifica la cantidad de dobles y triples marcados.');
  else if(r.modality==='conditioned'){
   const allowed=['V','X','D'],max={V:marks.length,X:marks.filter(n=>col[n-1].includes('X')).length,D:marks.filter(n=>col[n-1].includes('2')).length},minV=marks.filter(n=>!col[n-1].includes('1')).length;
   if(!allowed.some(k=>c[k]?.length)||Object.keys(c).some(k=>!allowed.includes(k)||!Array.isArray(c[k])||new Set(c[k]).size!==c[k].length||c[k].some(n=>!Number.isInteger(n)||n<(k==='V'?minV:0)||n>max[k])))errors.push('Revisa los valores permitidos de variantes, equis y doses.');
  }
  if(r.elige!==null)errors.push('Elige8 no disponible para reducidas y condicionadas.');
 }
 let count=null,eCount=null;
 if(!errors.length){const dist=system?qSystemDist(r):null;count=(system?(dist?.reduce((a,b)=>a+b,0)??0):cols.reduce((n,c)=>n+qProduct(c),0))*qProduct(pleno);eCount=r.elige===null?0:qProduct(r.elige.map(n=>cols[0][n-1]));if(!Number.isSafeInteger(count)||count<2||count>31104)errors.push('Número de apuestas fuera de cobertura (2–31.104).');}
 return {ready:!errors.length,errors,count,eCount};
}
function quinielaPrice(r){
 const v=validateQuiniela(r);if(!v.ready)return null;
 if(r.amountCents!==null)return {cents:r.amountCents,source:'manual'};
 const rule=LotoScanRules.at('quiniela',r.drawDate);return rule?{cents:v.count*rule.unitCents+v.eCount*rule.eligeCents,source:'tariff'}:null;
}
function settleQuiniela(r,history){
 const v=validateQuiniela(r),pending=message=>({state:'pending',message,components:[]});
 if(!v.ready)return pending(v.errors.join(' '));
 const draw=history?.[r.drawDate],win=draw?.result,signs=win?.quiniela_signs,pleno=String(win?.pleno_15??'').replace(/[-\s]/g,'').toUpperCase();
 if(!draw||draw.issues?.length||draw.draw?.date!==r.drawDate||draw.draw?.game_id!=='LAQU'||!/^\d+$/.test(String(draw.draw?.jornada))||!/^\d{4}-\d{4}$/.test(String(draw.draw?.temporada))||r.jornada&&Number(r.jornada)!==Number(draw.draw.jornada)||r.season&&r.season!==draw.draw.temporada||!Array.isArray(signs)||signs.length!==14||signs.some(x=>!['1','X','2'].includes(x))||!(/^[012M]{2}$/.test(pleno))||!Array.isArray(draw.prizes))return pending('Jornada, temporada o escrutinio oficial pendiente o incoherente.');
 const money=p=>/^\d+(?:\.\d{1,2})?$/.test(String(p?.amount_eur))&&Number.isSafeInteger(Math.round(Number(p.amount_eur)*100))?Math.round(Number(p.amount_eur)*100):null;
 const rows=draw.prizes.filter(p=>p?.product==='LAQU');
 if(rows.length!==6||rows.some((p,i)=>Number(p.category_code)!==i+1||money(p)===null||!/^\d+$/.test(String(p.winners))||Number(p.winners)===0&&money(p)>0||i<2&&Number(p.winners)>0&&money(p)===0)||Number(rows[0].winners)>Number(rows[1].winners))return pending('Categorías oficiales incompletas o incoherentes.');
 const counts=Array(7).fill(0),rowPrizes=[],multiplier=qProduct(r.pleno),special=r.pleno.every((p,i)=>p.includes(pleno[i]));
 if(['reduced','conditioned'].includes(r.modality)){const dist=qSystemDist(r,signs);if(!dist)return pending('Sistema no validado.');for(let hits=10;hits<=14;hits++)counts[16-hits]+=dist[hits]*multiplier;if(special)counts[1]+=dist[14];}
 else for(const [index,col] of r.columns.entries()){
  let dist=[1];for(let i=0;i<14;i++){const hit=Number(col[i].includes(signs[i])),miss=col[i].length-hit,next=Array(dist.length+1).fill(0);dist.forEach((n,j)=>{next[j]+=n*miss;next[j+1]+=n*hit;});dist=next;}
  for(let hits=10;hits<=14;hits++)counts[16-hits]+=dist[hits]*multiplier;
  if(special)counts[1]+=dist[14];
  if(r.modality==='several'){let cents=special?dist[14]*money(rows[0]):0;for(let hits=10;hits<=14;hits++)cents+=dist[hits]*multiplier*money(rows[15-hits]);rowPrizes.push({index:index+1,cents});}
 }
 const components=[];for(let i=1;i<=6;i++)if(counts[i])components.push({label:counts[i]+' × '+String(rows[i-1].category_label).trim()+(money(rows[i-1])===0?' · sin premio abonable':''),count:counts[i],amount:counts[i]*money(rows[i-1])/100});
 if(r.elige!==null){
  const e=draw.prizes.filter(p=>p?.product==='ELIGE8');
  if(String(win.elige8?.activo)!=='1'||e.length!==1||Number(e[0].category_code)!==1||money(e[0])===null||!/^\d+$/.test(String(e[0].winners))||Number(e[0].winners)===0&&money(e[0])>0)return pending('Escrutinio Elige8 pendiente o incoherente.');
  // Norma 9ª: the paid category is the highest number of hits published,
  // not necessarily eight. The additional game uses only block 1.
  const category=/^([0-8])\s+Acertados\s+8$/i.exec(String(e[0].category_label??'').trim());
  if(!category)return pending('Categoría de aciertos Elige8 no reconocida.');
  const target=Number(category[1]),winners=Number(e[0].winners),unit=money(e[0]);
  if(target===0&&(winners!==0||unit!==0)||target>0&&winners===0&&unit>0||winners>0&&unit===0)return pending('Categoría Elige8 incoherente.');
  // Expand the eight selected positions only; no Pleno multiplier, no
  // second block, and no multiplier for unselected matches.
  let dist=[1];
  for(const n of r.elige){
   const choices=r.columns[0][n-1],hit=Number(choices.includes(signs[n-1])),miss=choices.length-hit,next=Array(dist.length+1).fill(0);
   dist.forEach((v,i)=>{next[i]+=v*miss;next[i+1]+=v*hit;});dist=next;
  }
  if(dist.reduce((a,b)=>a+b,0)!==v.eCount)return pending('Desarrollo Elige8 incoherente.');
  if(target>0&&dist.slice(target+1).some(n=>n>0))return pending('La apuesta supera la categoría Elige8 publicada; se requiere revisión del escrutinio.');
  if(target>0&&dist[target])components.push({label:'Elige8 · '+target+' acierto'+(target===1?'':'s')+(unit===0?' · sin premio abonable':''),count:dist[target],amount:dist[target]*unit/100});
  if(target===0&&dist.slice(1).some(n=>n>0))return pending('La apuesta supera la categoría Elige8 publicada; se requiere revisión del escrutinio.');
 }
 const cents=components.reduce((n,c)=>n+Math.round(c.amount*100),0);
 if(!Number.isSafeInteger(cents))return pending('Importe fuera de rango.');
 return {state:cents>0?'won':components.length?'matched_unpaid':'lost',prize:cents/100,components,draw,rowPrizes,message:'Comprobado con el histórico SELAE de LotoScan. El Pleno al 15 se acumula a los 14 aciertos; Elige8 se evalúa por separado.'};
}
;
// Quinigol, normas 4,5,7,9,10: six exact scores, each 0,1,2,M.
const G_GOALS='012M',G_SCORES=[...G_GOALS].flatMap(a=>[...G_GOALS].map(b=>a+b));
function gAxes(scores){return [0,1].map(i=>[...G_GOALS].filter(n=>scores.some(v=>v[i]===n)));}
function gCross(axes){return axes[0].flatMap(a=>axes[1].map(b=>a+b));}
function validateQuinigol(r){
 const errors=[],cols=r?.columns,simple=r?.modality==='simple',multi=['teams','scores'].includes(r?.modality);
 if(!simple&&!multi||!Array.isArray(cols)||cols.length<1||cols.length>(simple?6:1)||cols.some(c=>!Array.isArray(c)||c.length!==6||c.some(m=>!Array.isArray(m)||m.length<1||m.length>(simple?1:16)||new Set(m).size!==m.length||m.some(v=>!G_SCORES.includes(v))||r.modality==='teams'&&gCross(gAxes(m)).length!==m.length)))errors.push('Completa los seis marcadores de cada apuesta.');
 if(!LotoScanRules.dateOf(r?.drawDate)||r.drawCount!==1||r.subscription!==0)errors.push('Indica la fecha de una única jornada.');
 if(r?.jornada&&!/^\d{1,3}$/.test(r.jornada))errors.push('Jornada no válida.');
 if(r?.season&&!/^\d{4}-\d{4}$/.test(r.season))errors.push('Temporada no válida.');
 if(r?.amountCents!==null&&(!Number.isSafeInteger(r.amountCents)||r.amountCents<0))errors.push('Importe no válido.');
 const count=errors.length?null:cols.reduce((n,c)=>n+c.reduce((p,m)=>p*m.length,1),0);
 if(count!==null&&(count<(simple?1:2)||count>(simple?6:10368)))errors.push('Número de apuestas fuera de cobertura (1–6 sencillas o 2–10.368 múltiples).');
 return {ready:!errors.length,errors,count};
}
function quinigolPrice(r){
 const v=validateQuinigol(r);if(!v.ready)return null;if(r.amountCents!==null)return {cents:r.amountCents,source:'manual'};
 const rule=LotoScanRules.at('quinigol',r.drawDate);return rule?{cents:v.count*rule.unitCents,source:'tariff'}:null;
}
function quinigolDistribution(r,win){
 const dist=Array(7).fill(0);
 for(const col of r.columns){
  let d=[1];for(let i=0;i<6;i++){const hit=Number(col[i].includes(win[i])),miss=col[i].length-hit,next=Array(d.length+1).fill(0);d.forEach((n,j)=>{next[j]+=n*miss;next[j+1]+=n*hit;});d=next;}
  d.forEach((n,i)=>{dist[i]+=n;});
 }
 return dist;
}
function settleQuinigol(r,history){
 const v=validateQuinigol(r),pending=message=>({state:'pending',message,components:[]});
 if(!v.ready)return pending(v.errors.join(' '));
 const draw=history?.[r.drawDate],raw=draw?.result?.quinigol_scores,win=Array.isArray(raw)?raw.map(v=>String(v).trim().toUpperCase().replace(/-/g,'')):null;
 if(!draw||draw.issues?.length||draw.draw?.date!==r.drawDate||draw.draw?.game_id!=='QGOL'||!/^\d+$/.test(String(draw.draw?.jornada))||!/^\d{4}-\d{4}$/.test(String(draw.draw?.temporada))||r.jornada&&Number(r.jornada)!==Number(draw.draw.jornada)||r.season&&r.season!==draw.draw.temporada||!win||win.length!==6||win.some(v=>!G_SCORES.includes(v))||!Array.isArray(draw.prizes))return pending('Jornada, temporada o escrutinio oficial pendiente o incoherente.');
 const money=p=>/^\d+(?:\.\d{1,2})?$/.test(String(p?.amount_eur))&&Number.isSafeInteger(Math.round(Number(p.amount_eur)*100))?Math.round(Number(p.amount_eur)*100):null;
 const rows=draw.prizes.filter(p=>p?.product==='QGOL');
 if(rows.length!==5||rows.some((p,i)=>Number(p.category_code)!==i+1||money(p)===null||!/^\d+$/.test(String(p.winners))||Number(p.winners)===0&&money(p)>0||i===0&&Number(p.winners)>0&&money(p)===0||i>0&&money(p)>0&&money(p)<100))return pending('Categorías oficiales incompletas o incoherentes.');
 const dist=quinigolDistribution(r,win),components=[],rowPrizes=r.modality==='simple'?r.columns.map((col,i)=>{const d=quinigolDistribution({...r,columns:[col]},win);let cents=0;for(let hits=6;hits>=2;hits--)cents+=d[hits]*money(rows[6-hits]);return {index:i+1,cents};}):[];
 for(let hits=6;hits>=2;hits--){const count=dist[hits],p=rows[6-hits];if(count)components.push({label:count+' × '+hits+' aciertos'+(money(p)===0?' · sin premio abonable':''),count,hits,amount:count*money(p)/100});}
 const cents=components.reduce((n,c)=>n+Math.round(c.amount*100),0);
 if(!Number.isSafeInteger(cents))return pending('Importe fuera de rango.');
 return {state:cents>0?'won':components.length?'matched_unpaid':'lost',prize:cents/100,components,draw,win,rowPrizes,distribution:dist,message:'Comprobado con el histórico SELAE de LotoScan. Premio bruto según el escrutinio publicado; no acredita derecho de cobro.'};
}
;
// Normas 17–23, junio 2026: 6/31, 1–4 horses, receipt-wide refund.
const LOTU_COUNTS=Object.freeze({6:1,7:7,8:28,9:84,10:210});
function lototurfCount(rows){return rows.reduce((n,x)=>n+(LOTU_COUNTS[x.main.length]||0)*x.extra.length,0);}
function lototurfInts(a,min,max,lo,hi){return Array.isArray(a)&&a.length>=lo&&a.length<=hi&&new Set(a).size===a.length&&a.every(n=>Number.isInteger(n)&&n>=min&&n<=max);}
function validateLototurf(r){
 const errors=[],rows=r?.selections,multi=r?.modality==='multiple';
 if(!['simple','several','multiple'].includes(r?.modality)||!Array.isArray(rows)||!rows.length||rows.length>6||multi&&rows.length!==1||r.modality==='simple'&&rows.length!==1||r.modality==='several'&&rows.length<2||rows.some(x=>!x||!lototurfInts(x.main,1,31,6,multi?10:6)||!lototurfInts(x.extra,1,12,1,multi?4:1)))errors.push('Completa seis números y un caballo por apuesta, o una selección múltiple.');
 const count=errors.length?null:lototurfCount(rows);
 if(count!==null&&(count!==r.combinationCount||multi&&count<2||count>840))errors.push('Número de combinaciones incoherente.');
 if(!LotoScanRules.dateOf(r?.drawDate)||r.drawCount!==1||r.subscription!==0)errors.push('Selecciona la fecha de una única jornada.');
 const refund=r?.complements?.reintegro;
 if(!Number.isInteger(refund)||refund<0||refund>9)errors.push('Indica el reintegro impreso.');
 if(r?.amountCents!==null&&(!Number.isSafeInteger(r.amountCents)||r.amountCents<0))errors.push('Importe no válido.');
 return {ready:!errors.length,errors,count};
}
function lototurfCategory(hits,horse){return hits>=4?(6-hits)*2+(horse?1:2):hits===3&&horse?7:null;}
function expandLototurf(r){
 if(!validateLototurf(r).ready)return null;
 const out=[];for(const row of r.selections){const visit=(i,chosen)=>{if(chosen.length===6){for(const horse of row.extra)out.push({main:chosen,horse});return;}for(let j=i;j<=row.main.length-(6-chosen.length);j++)visit(j+1,[...chosen,row.main[j]]);};visit(0,[]);}
 return out.length===r.combinationCount?out:null;
}
// A participant list must come from the final official race record, not from guessed dorsals.
// Without it a nonmatching horse may be substituted by rule 22.2.
function effectiveLototurfHorse(horse,participants){
 if(!lototurfInts(participants,1,12,1,12))return null;
 const active=new Set(participants);
 for(let i=0;i<12;i++){const n=(horse-1-i+12)%12+1;if(active.has(n))return n;}
 return null;
}
// Archivo local de documentos SELAE, revisado 04/12/2026.
// Los inscritos y retirados anunciados NO constituyen un acta de salida definitiva.
// Un array de retiradas vacío solo indica que no se ha archivado ningún aviso.
const HIPICA_DOCUMENTS={
 "2026-11-22": {
  "date": "2026-11-22",
  "jornada": 73,
  "season": 2026,
  "programs": {
   "4": [
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11,
    12
   ]
  },
  "sources": [
   {
    "kind": "program",
    "url": "https://www.loteriasyapuestas.es/f/loterias/documentos/Lototurf/Programas%20de%20carreras/Temporada%202026/Programa%20LT%2073.pdf",
    "races": [
     4
    ]
   },
   {
    "kind": "withdrawals",
    "url": "https://www.loteriasyapuestas.es/f/loterias/documentos/Apuestas_H%C3%ADpicas/Caballos%20retirados/Temporada%202026/Caballos%20Retirados%2073%202026.pdf",
    "published": "2026-11-21"
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52783/20261122",
    "races": [
     1
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52782/20261122",
    "races": [
     2
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52785/20261122",
    "races": [
     3
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52784/20261122",
    "races": [
     4
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52786/20261122",
    "races": [
     5
    ]
   }
  ],
  "withdrawals": [
   {
    "race": 3,
    "horse": 5,
    "announced": "2026-11-21"
   }
  ],
  "final": {
   "1": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52783/20261122",
    "confirmed": "2026-12-05",
    "participants": [
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9
    ],
    "winners": [
     4
    ],
    "withdrawn": [
     1
    ],
    "order": [
     4,
     5,
     2,
     6,
     3,
     9,
     8,
     7
    ]
   },
   "2": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52782/20261122",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9,
     10
    ],
    "winners": [
     2
    ],
    "withdrawn": [],
    "order": [
     2,
     10,
     4,
     1,
     9,
     3,
     6,
     5,
     8,
     7
    ]
   },
   "3": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52785/20261122",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     6,
     7,
     8,
     9,
     10,
     11,
     12,
     13,
     14,
     15,
     16,
     17,
     18,
     19,
     20
    ],
    "winners": [
     10
    ],
    "withdrawn": [
     5
    ],
    "order": [
     10,
     17,
     1,
     12,
     18,
     13,
     11,
     7,
     8,
     15,
     14,
     4,
     16,
     9,
     19,
     6,
     3,
     20,
     2
    ]
   },
   "4": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52784/20261122",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9,
     10,
     11,
     12
    ],
    "winners": [
     2
    ],
    "withdrawn": [],
    "order": [
     2,
     8,
     5,
     6,
     4,
     11,
     7,
     9,
     3,
     1,
     12,
     10
    ]
   },
   "5": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52786/20261122",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9,
     10,
     11
    ],
    "winners": [
     11
    ],
    "second": [
     7
    ],
    "withdrawn": [],
    "order": [
     11,
     7,
     6,
     3,
     5,
     1,
     8,
     4,
     9,
     2,
     10
    ]
   }
  },
  "venue": "Hipódromo de La Zarzuela",
  "reviewed": "2026-12-05"
 },
 "2026-11-29": {
  "date": "2026-11-29",
  "jornada": 74,
  "season": 2026,
  "programs": {
   "4": [
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11,
    12
   ]
  },
  "sources": [
   {
    "kind": "program",
    "url": "https://www.loteriasyapuestas.es/f/loterias/documentos/Lototurf/Programas%20de%20carreras/Temporada%202026/Programa%20LT%2074.pdf",
    "races": [
     4
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52789/20261129",
    "races": [
     1
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52788/20261129",
    "races": [
     2
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52791/20261129",
    "races": [
     3
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52792/20261129",
    "races": [
     4
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52790/20261129",
    "races": [
     5
    ]
   }
  ],
  "withdrawals": [],
  "final": {
   "1": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52789/20261129",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5
    ],
    "winners": [
     2
    ],
    "withdrawn": [],
    "order": [
     2,
     1,
     3,
     4,
     5
    ]
   },
   "2": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52788/20261129",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9,
     11
    ],
    "winners": [
     4
    ],
    "withdrawn": [
     10
    ],
    "order": [
     4,
     8,
     1,
     3,
     9,
     6,
     7,
     11,
     5,
     2
    ]
   },
   "3": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52791/20261129",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9
    ],
    "winners": [
     5
    ],
    "withdrawn": [],
    "order": [
     5,
     1,
     2,
     7,
     8,
     4,
     9,
     6,
     3
    ]
   },
   "4": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52792/20261129",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     3,
     4,
     5,
     6,
     7,
     8,
     9,
     10,
     11,
     12
    ],
    "winners": [
     5
    ],
    "withdrawn": [
     2
    ],
    "order": [
     5,
     11,
     1,
     9,
     12,
     7,
     8,
     4,
     6,
     10,
     3
    ]
   },
   "5": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52790/20261129",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9
    ],
    "winners": [
     8
    ],
    "second": [
     2
    ],
    "withdrawn": [],
    "order": [
     8,
     2,
     7,
     4,
     5,
     1,
     6,
     3,
     9
    ]
   }
  },
  "venue": "Hipódromo de La Zarzuela",
  "reviewed": "2026-12-05"
 },
 "2026-12-06": {
  "date": "2026-12-06",
  "jornada": 75,
  "season": 2026,
  "programs": {
   "1": [
    1,
    2,
    3,
    4
   ],
   "2": [
    1,
    2,
    3,
    4,
    5,
    6,
    7
   ],
   "3": [
    1,
    2,
    3,
    4,
    5,
    6,
    7
   ],
   "4": [
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11
   ],
   "5": [
    1,
    2,
    3,
    4,
    5,
    6
   ]
  },
  "sources": [
   {
    "kind": "program",
    "url": "https://www.loteriasyapuestas.es/f/loterias/documentos/Lototurf/Programas%20de%20carreras/Temporada%202026/Programa%20LT%2075.pdf",
    "races": [
     4
    ]
   },
   {
    "kind": "program",
    "url": "https://www.loteriasyapuestas.es/f/loterias/documentos/Qu%C3%ADntuple%20Plus/Programas%20de%20carreras/Temporada%202026/PROGRAMA_DE_CARRERAS_APUESTA_H%C3%8DPICA_06_12_26.pdf",
    "races": [
     1,
     2,
     3,
     4,
     5
    ]
   },
   {
    "kind": "withdrawals",
    "url": "https://www.loteriasyapuestas.es/f/loterias/documentos/Apuestas_H%C3%ADpicas/Caballos%20retirados/Temporada%202026/Caballos%20Retirados%2075_2%202026.pdf",
    "published": "2026-12-04"
   }
  ],
  "withdrawals": [
   {
    "race": 2,
    "horse": 5,
    "announced": "2026-12-04"
   },
   {
    "race": 3,
    "horse": 3,
    "announced": "2026-12-01"
   }
  ],
  "final": {}
 },
 "2026-11-08": {
  "date": "2026-11-08",
  "jornada": 70,
  "season": 2026,
  "programs": {},
  "sources": [
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52770/20261108",
    "races": [
     1
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52773/20261108",
    "races": [
     2
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52772/20261108",
    "races": [
     3
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52771/20261108",
    "races": [
     4
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52774/20261108",
    "races": [
     5
    ]
   }
  ],
  "withdrawals": [],
  "final": {
   "1": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52770/20261108",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9
    ],
    "winners": [
     1
    ],
    "withdrawn": [],
    "order": [
     1,
     2,
     5,
     8,
     3,
     7,
     9,
     4,
     6
    ]
   },
   "2": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52773/20261108",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9,
     10,
     11,
     12
    ],
    "winners": [
     5
    ],
    "withdrawn": [],
    "order": [
     5,
     9,
     10,
     12,
     1,
     3,
     8,
     7,
     11,
     6,
     4,
     2
    ]
   },
   "3": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52772/20261108",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9,
     10,
     11,
     12,
     13
    ],
    "winners": [
     4
    ],
    "withdrawn": [],
    "order": [
     4,
     10,
     9,
     8,
     12,
     11,
     7,
     3,
     6,
     5,
     1,
     2,
     13
    ]
   },
   "4": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52771/20261108",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9,
     10,
     11,
     12
    ],
    "winners": [
     5
    ],
    "withdrawn": [],
    "order": [
     5,
     8,
     3,
     1,
     2,
     4,
     11,
     12,
     10,
     6,
     7,
     9
    ]
   },
   "5": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52774/20261108",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     3,
     4,
     5,
     6,
     7,
     8,
     9,
     10,
     11,
     12,
     13
    ],
    "winners": [
     6
    ],
    "second": [
     12
    ],
    "withdrawn": [
     2
    ],
    "order": [
     6,
     12,
     1,
     13,
     7,
     5,
     11,
     4,
     10,
     3,
     9,
     8
    ]
   }
  },
  "venue": "Hipódromo de La Zarzuela",
  "reviewed": "2026-12-05"
 },
 "2026-11-15": {
  "date": "2026-11-15",
  "jornada": 72,
  "season": 2026,
  "programs": {},
  "sources": [
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52778/20261115",
    "races": [
     1
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52776/20261115",
    "races": [
     2
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52780/20261115",
    "races": [
     3
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52779/20261115",
    "races": [
     4
    ]
   },
   {
    "kind": "race_result",
    "url": "https://www.hipodromodelazarzuela.es/carreras/carrera/52777/20261115",
    "races": [
     5
    ]
   }
  ],
  "withdrawals": [],
  "final": {
   "1": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52778/20261115",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     6,
     7
    ],
    "winners": [
     6
    ],
    "withdrawn": [
     5
    ],
    "order": [
     6,
     7,
     1,
     2,
     3,
     4
    ]
   },
   "2": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52776/20261115",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6
    ],
    "winners": [
     2
    ],
    "withdrawn": [],
    "order": [
     2,
     6,
     1,
     5,
     3,
     4
    ]
   },
   "3": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52780/20261115",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     3,
     4,
     5,
     6,
     7,
     8,
     9,
     10,
     11,
     12,
     13,
     14,
     15
    ],
    "winners": [
     7
    ],
    "withdrawn": [
     2
    ],
    "order": [
     7,
     1,
     10,
     6,
     5,
     8,
     3,
     11,
     14,
     9,
     12,
     15,
     4,
     13
    ]
   },
   "4": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52779/20261115",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     5,
     6,
     7,
     8,
     9,
     10,
     11,
     12
    ],
    "winners": [
     6
    ],
    "withdrawn": [
     4
    ],
    "order": [
     6,
     1,
     5,
     8,
     10,
     11,
     2,
     12,
     9,
     7,
     3
    ]
   },
   "5": {
    "status": "final",
    "method": "race",
    "source": "https://www.hipodromodelazarzuela.es/carreras/carrera/52777/20261115",
    "confirmed": "2026-12-05",
    "participants": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9
    ],
    "winners": [
     6
    ],
    "second": [
     1
    ],
    "withdrawn": [],
    "order": [
     6,
     1,
     5,
     4,
     7,
     2,
     8,
     3,
     9
    ]
   }
  },
  "venue": "Hipódromo de La Zarzuela",
  "reviewed": "2026-12-05"
 }
};
// Separate allowlist: HZ publishes actual race results in HTML, not lottery prizes.
function hipicaRaceSource(url,date){
 if(typeof url!=='string')return false;
 const d=date.replace(/-/g,'');
 const parts=date.split('-'),suffix=parts[2]+'-'+parts[1]+'-'+parts[0]+'.pdf';
 const gha='https://www.granhipodromodeandalucia.es/wp-content/uploads/'+parts[0]+'/';
 if(typeof url==='string'&&url.startsWith(gha)){
  const tail=url.slice(gha.length);
  if(/^(0[1-9]|1[0-2])\/(RESULTADOS|PARTICIPANTES-DEFINITIVOS)-GHA-/.test(tail)&&[tail.slice(0,3)+'RESULTADOS-GHA-'+suffix,tail.slice(0,3)+'PARTICIPANTES-DEFINITIVOS-GHA-'+suffix].includes(tail))return true;
 }
 return /^https:\/\/www\.hipodromodelazarzuela\.es\/carreras\/carrera\/[0-9]+\/[0-9]{8}$/.test(url)&&url.endsWith('/'+d)
 ||url==='https://jockey-club.es/datos-de-jornada/?date='+d+'&id=2'
 ||url==='https://jockey-club.es/datos-de-jornada/?date='+d+'&id=1'
 ||date==='2026-12-08'&&url==='https://jockey-club.es/datos-de-jornada/?date='+d+'&id=6'
 ||date==='2026-11-12'&&/^https:\/\/federaciobaleardetrot\.com\/verCarrera\.php\?idCarrera=156(?:467|468|469|470|471)&idTipo=3$/.test(url);
}
function hipicaSource(url){return typeof url==='string'&&/^https:\/\/www\.loteriasyapuestas\.es\/f\/loterias\/documentos\/[A-Za-z0-9_%./-]+\.pdf$/.test(url)&&!url.includes('..');}
// A Drive URL alone is not evidence. Accept only the dated GHA program
// obtained from its official event; grandfather two already audited archives.
// New venues require explicit official-program mapping provenance from the
// validated collector, not a blanket exemption for an entire domain.
function hipicaMappedSource(source,date,doc){
 const p=source.provenance,hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 if(!p||p.kind!=='official_program_mapping'||p.date!==date||!hex(source.sha256)||!hex(p.program_sha256)||!Array.isArray(source.races)||!source.races.length||new Set(source.races).size!==source.races.length||source.races.some(i=>!Number.isInteger(i)||i<1||i>5))return false;
 const d=date.replace(/-/g,''),parts=date.split('-');
 const expected='https://www.loteriasyapuestas.es/f/loterias/documentos/Quíntuple Plus/Programas de carreras/Temporada '+parts[0]+'/PROGRAMA_DE_CARRERAS_APUESTA_HÍPICA_'+parts[2]+'_'+parts[1]+'_'+parts[0].slice(2)+'.pdf';
 try{if(decodeURIComponent(p.program_url)!==expected)return false;}catch{return false;}
 if(!doc.sources.some(s=>s.kind==='program'&&s.url===p.program_url&&s.sha256===p.program_sha256&&s.races?.join(',')==='1,2,3,4,5'))return false;
 const m=p.mapping;
 if(!m||Object.keys(m).sort().join(',')!=='1,2,3,4,5')return false;
 const numbers=[1,2,3,4,5].map(i=>p.provider==='JCE'?m[i]:m[i]?.ordinal);
 if(numbers.some((n,i)=>!Number.isInteger(n)||n<1||(i>0&&n<=numbers[i-1])))return false;
 if(p.provider==='JCE'){
  const venues={1:'Hipódromo de La Zarzuela',2:'Gran Hipódromo de Andalucía',3:'Hipódromo de San Sebastián',6:'Hipódromo de Pineda',10:'Hipódromo de Sanlúcar de Barrameda'};
  return venues[p.venue_id]===doc.venue&&source.url==='https://jockey-club.es/datos-de-jornada/?date='+d+'&id='+p.venue_id;
 }
 if(p.provider!=='FBT'||({1:'Hipódromo de Son Pardo',2:'Hipódromo de Manacor'})[p.venue_id]!==doc.venue||!Number.isInteger(p.meeting_id)||p.meeting_id<1||!hex(p.meeting_sha256)||!hex(p.calendar_sha256)||source.races.length!==1)return false;
 const ids=[1,2,3,4,5].map(i=>m[i]?.id);
 if(ids.some(n=>!Number.isInteger(n)||n<1)||new Set(ids).size!==5)return false;
 const i=source.races[0],type=source.kind==='race_result'?3:1;
 return source.url==='https://federaciobaleardetrot.com/verCarrera.php?idCarrera='+m[i].id+'&idTipo='+type;
}
function hipicaSourceRecord(source,date,doc){
 if(!source||typeof source.url!=='string')return false;
 if(['race_program','race_result'].includes(source.kind)&&source.provenance?.kind==='official_program_mapping')return hipicaMappedSource(source,date,doc);
 if(source.kind==='race_result')return hipicaRaceSource(source.url,date);
 if(source.kind!=='race_program')return hipicaSource(source.url);
 if(hipicaRaceSource(source.url,date))return true;
 const m=/^https:\/\/drive\.usercontent\.google\.com\/download\?id=([A-Za-z0-9_-]{20,100})&export=download&confirm=t$/.exec(source.url);
 if(!m||doc.venue!=='Gran Hipódromo de Andalucía'||!(/^[a-f0-9]{64}$/.test(source.sha256??''))||!Array.isArray(source.races)||source.races.join(',')!=='1,2,3,4,5')return false;
 const historical={
  '2026-12-13':['1ZnBuqYbeDky1hJzOEfby335Fmm9UVlS-','90cd37b61a67be0f1de5b3fa88359fe795021e26de7d41bdac21e17a4cbba5e8'],
  '2026-12-20':['15BRgXf3ucWqb-0TXBAyCieX6Y-Ou5geB','78e39492f401d4587194597b8f3c8b88edcf00150fc61749f5f2944057fb6fec']
 };
 const old=historical[date];
 // Historical exceptions are exact, even if a provenance object is added.
 if(old)return m[1]===old[0]&&source.sha256===old[1];
 const p=source.provenance,stamp=date.split('-').reverse().join('-');
 if(!p||p.kind!=='official_event_link'||p.date!==date||p.label!=='PARTICIPANTES DEFINITIVOS GHA '+stamp||!(/^https:\/\/www\.granhipodromodeandalucia\.es\/\?tribe_events=[a-z0-9-]+$/.test(p.event_url??''))||!(/^[a-f0-9]{64}$/.test(p.event_sha256??'')))return false;
 return p.link==='https://drive.google.com/file/d/'+m[1]+'/view';
}
function hipicaDorsals(a,max){return Array.isArray(a)&&a.length>0&&a.length<=max&&new Set(a).size===a.length&&a.every(n=>Number.isInteger(n)&&n>=1&&n<=max);}
function hipicaRaceRecord(date,race,archive=HIPICA_DOCUMENTS){
 const doc=archive?.[date];if(!doc||doc.date!==date||doc.season!==Number(date.slice(0,4))||!Number.isInteger(doc.jornada)||doc.jornada<1||!Number.isInteger(race)||race<1||race>5||!Array.isArray(doc.sources)||!doc.sources.length||doc.sources.some(x=>!hipicaSourceRecord(x,date,doc))||!Array.isArray(doc.withdrawals))return null;
 const max=20,program=doc.programs?.[race]??null;
 if(program!==null&&(!hipicaDorsals(program,max)||!doc.sources.some(x=>['program','race_program'].includes(x.kind)&&x.races?.includes(race))))return null;
 const notices=doc.withdrawals.filter(x=>x.race===race);
 if(notices.some(x=>!Number.isInteger(x.horse)||x.horse<1||x.horse>max||!LotoScanRules.dateOf(x.announced)||x.announced>date||program&&!program.includes(x.horse)||!doc.sources.some(y=>y.kind==='withdrawals'&&LotoScanRules.dateOf(y.published)&&y.published>=x.announced)))return null;
 const withdrawn=[...new Set(notices.map(x=>x.horse))];
 const final=doc.final?.[race]??null;
 if(final!==null){
  // Final evidence must explicitly record effective starters and all winning dorsals.
  // Never infer it from a program or an incomplete withdrawal notice.
  if(final.status!=='final'||final.method!=='race'||!doc.sources.some(x=>x.kind==='race_result'&&x.url===final.source&&x.races?.includes(race)&&hipicaSourceRecord(x,date,doc))||!LotoScanRules.dateOf(final.confirmed)||final.confirmed<date||!hipicaDorsals(final.participants,max)||!hipicaDorsals(final.winners,max)||final.winners.some(n=>!final.participants.includes(n))||program&&final.participants.some(n=>!program.includes(n))||withdrawn.some(n=>final.participants.includes(n)))return null;
  if(!Array.isArray(final.withdrawn)||new Set(final.withdrawn).size!==final.withdrawn.length||final.withdrawn.some(n=>!Number.isInteger(n)||n<1||n>max||final.participants.includes(n))||withdrawn.some(n=>!final.withdrawn.includes(n))||!hipicaDorsals(final.order,max)||!Array.isArray(final.unclassified??[])||new Set(final.unclassified??[]).size!==(final.unclassified??[]).length||(final.unclassified??[]).some(n=>!final.participants.includes(n)||final.order.includes(n))||final.order.length+(final.unclassified??[]).length!==final.participants.length||final.order.some(n=>!final.participants.includes(n))||final.winners.length!==1||final.winners[0]!==final.order[0]||race===5&&(!hipicaDorsals(final.second,max)||final.second.length!==1||final.second[0]!==final.order[1]))return null;
  if(program&&program.some(n=>!final.participants.includes(n)&&!final.withdrawn.includes(n)))return null;
  // Preserve explicit dead heats without treating tied third-place runners
  // as separate official ranks. This engine still refuses winning/second
  // place ties until the separate prize rules have been validated.
  if(final.rank_groups!==undefined){
   if(!Array.isArray(final.rank_groups)||!final.rank_groups.length)return null;
   let rank=1;const order=[];
   for(const g of final.rank_groups){
    if(!g||g.rank!==rank||!hipicaDorsals(g.dorsals,max)||rank<=2&&g.dorsals.length!==1)return null;
    order.push(...g.dorsals);rank+=g.dorsals.length;
   }
   if(order.length!==final.order.length||order.some((n,i)=>n!==final.order[i]))return null;
   if(!hipicaDorsals(final.second,max)||final.second.length!==1||final.second[0]!==order[1])return null;
  }else if(date==='2026-12-08')return null;
 }
 return {date,race,jornada:doc.jornada,program,withdrawn:final?final.withdrawn:withdrawn,notices,final,sources:doc.sources};
}
// Validate the complementary archive independently before using any new record.
function mergeHipicaArchive(incoming,games){
 if(!incoming||typeof incoming!=='object'||Array.isArray(incoming))return 0;
 let accepted=0;
 for(const [date,doc] of Object.entries(incoming)){
  if(!LotoScanRules.dateOf(date)||!doc||doc.date!==date)continue;
  const q=games?.QUPL?.[date],l=games?.LOTU?.[date];
  const valid=(d,g)=>d?.source?.provider==='SELAE'&&d.source.endpoint==='fechav3'&&d.draw?.game_id===g&&d.draw?.date===date&&/^\d{10}$/.test(String(d.draw.id_sorteo))&&Number(String(d.draw.id_sorteo).slice(-3))===doc.jornada&&Array.isArray(d.issues)&&d.issues.every(x=>g==='LOTU'&&x==='lototurf_C_R_semantics_pending_validation');
  const wins=q?.result?.races,second=q?.result?.second_fifth_race,horse=l?.result?.complementary;
  if(!q&&!l||q&&(!valid(q,'QUPL')||!Array.isArray(wins)||wins.length!==5||wins.some(n=>!Number.isInteger(n)||n<1||n>20)||!Number.isInteger(second)||second<1||second>20||second===wins[4])||l&&(!valid(l,'LOTU')||!Number.isInteger(horse)||horse<1||horse>12)||q&&l&&wins[3]!==horse)continue;
  const finalKeys=Object.keys(doc.final??{}).map(Number);
  if(!finalKeys.length||finalKeys.some(i=>!Number.isInteger(i)||i<1||i>5))continue;
  const use=finalKeys.filter(i=>q||i===4&&l);
  if(!use.length)continue;
  const candidate={...doc,final:Object.fromEntries(use.map(i=>[i,doc.final[i]]))};
  const records=Array.from({length:5},(_,i)=>hipicaRaceRecord(date,i+1,{[date]:candidate}));
  if(use.some(i=>{const f=records[i-1]?.final;return !f||q&&!f.winners.includes(wins[i-1])||q&&i===5&&!f.second.includes(second)||i===4&&(l&&!f.winners.includes(horse)||f.participants.some(n=>n>12));}))continue;
  const old=HIPICA_DOCUMENTS[date],oldKeys=Object.keys(old?.final??{}).map(Number);
  if(oldKeys.some(i=>!use.includes(i))||oldKeys.length>=use.length)continue;
  const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
  if(oldKeys.some(i=>['order','participants','withdrawn','winners','second','unclassified'].some(k=>!same(old.final[i][k]??[],candidate.final[i][k]??[]))))continue;
  if(old?.withdrawals?.some(x=>use.includes(x.race)&&!records[x.race-1]?.final.withdrawn.includes(x.horse)))continue;
  if(old?.programs&&Object.entries(old.programs).some(([i,p])=>{if(!use.includes(Number(i)))return false;const f=records[Number(i)-1]?.final;return !f||p.some(n=>!f.participants.includes(n)&&!f.withdrawn.includes(n))||[...f.participants,...f.withdrawn].some(n=>!p.includes(n));}))continue;
  HIPICA_DOCUMENTS[date]=candidate;accepted++;
 }
 return accepted;
}
;
function hipicaPredecessor(horse,participants,max,excluded=null){
 if(!Number.isInteger(horse)||horse<1||horse>max||!hipicaDorsals(participants,max))return null;
 for(let i=0;i<max;i++){const n=(horse-1-i+max)%max+1;if(n!==excluded&&participants.includes(n))return n;}return null;
}
// Rules 10.2 and 22.2 share predecessor semantics. Quintuple fifth race
// resolves the first position first, avoiding the original second pick, then the second.
function hipicaFifthPair(first,second,participants,max=20){
 if(first===second||!Number.isInteger(first)||!Number.isInteger(second)||first<1||second<1||first>max||second>max||!hipicaDorsals(participants,max)||participants.length<2)return null;
 const a=participants.includes(first)?first:hipicaPredecessor(first,participants,max,second);
 const b=participants.includes(second)&&second!==a?second:hipicaPredecessor(second,participants,max,a);
 return a!==null&&b!==null&&a!==b?[a,b]:null;
}
function lototurfRaceEvidence(date,officialHorse,archive=HIPICA_DOCUMENTS){
 const rec=hipicaRaceRecord(date,4,archive);
 if(!rec)return {status:'missing',record:null,evidence:null};
 if(rec.program&&!rec.program.includes(officialHorse)||rec.withdrawn.includes(officialHorse))return {status:'conflict',record:rec,evidence:null};
 if(rec.final){
  if(!rec.final.winners.includes(officialHorse)||rec.final.participants.some(n=>n>12))return {status:'conflict',record:rec,evidence:null};
  return {status:'final',record:rec,evidence:{participants:rec.final.participants,winners:rec.final.winners}};
 }
 return {status:'partial',record:rec,evidence:null};
}
// Notification callers require the final evidence from the exact published
// archive, not embedded historical documents or a merely decisive selection.
function horseEvidenceReady(code,date,row,doc){
 if(!['LOTU','QUPL'].includes(code)||!LotoScanRules.dateOf(date)||!doc||doc.date!==date||row?.source?.provider!=='SELAE'||row.source.endpoint!=='fechav3'||row.draw?.game_id!==code||row.draw.date!==date||!/^\d{10}$/.test(row.draw.id_sorteo)||Number(row.draw.id_sorteo.slice(-3))!==doc.jornada||!Array.isArray(row.issues)||row.issues.some(x=>code!=='LOTU'||x!=='lototurf_C_R_semantics_pending_validation'))return false;
 const w=row.result;
 if(code==='LOTU'){
  const raw=/^\s*(\d{1,2}(?:\s*-\s*\d{1,2}){5})\s+C\((\d{1,2})\)\s+R\((\d)\)\s*$/.exec(w?.raw_combination||'');
  if(!raw||!lototurfInts(w.numbers,1,31,6,6)||Number(raw[2])!==w.complementary||Number(raw[3])!==w.reintegro||raw[1].split('-').map(Number).sort((a,b)=>a-b).join(',')!==w.numbers.slice().sort((a,b)=>a-b).join(','))return false;
  return lototurfRaceEvidence(date,w.complementary,{[date]:doc}).status==='final';
 }
 if(!Array.isArray(w?.races)||w.races.length!==5||w.races.some(n=>!Number.isInteger(n)||n<1||n>20)||!Number.isInteger(w.second_fifth_race)||w.second_fifth_race===w.races[4])return false;
 const raw=/^\s*(\d{1,2}(?:\s*-\s*\d{1,2}){4})\s+C\((\d{1,2})\)\s*$/.exec(w.raw_combination||'');
 if(!raw||raw[1].split('-').map(Number).join(',')!==w.races.join(',')||Number(raw[2])!==w.second_fifth_race)return false;
 return w.races.every((n,i)=>{const f=hipicaRaceRecord(date,i+1,{[date]:doc})?.final;return !!f&&f.winners.includes(n)&&(i!==4||f.second.includes(w.second_fifth_race))});
}
function settleLototurf(r,history,raceEvidence={}){
 const pending=(message,draw=null,components=[])=>({state:'pending',message,draw,components}),bets=expandLototurf(r);
 if(!bets)return pending('Resguardo no verificable.');
 const draw=history?.[r.drawDate],w=draw?.result,rule=LotoScanRules.at('lototurf',r.drawDate);
 if(!rule||!draw||draw.source?.provider!=='SELAE'||draw.draw?.date!==r.drawDate||draw.draw?.game_id!=='LOTU'||!Array.isArray(draw.issues)||draw.issues.some(x=>x!=='lototurf_C_R_semantics_pending_validation')||!lototurfInts(w?.numbers,1,31,6,6)||!Number.isInteger(w.complementary)||w.complementary<1||w.complementary>12||!Number.isInteger(w.reintegro)||w.reintegro<0||w.reintegro>9||!Array.isArray(draw.prizes))return pending('Escrutinio incompleto o fuera de cobertura.');
 // Cross-check the original C/R representation, confirmed against SELAE's 29/11/2026 result.
 // Other issue flags are never ignored; the source history is not modified.
 const raw=/^\s*(\d{1,2}(?:\s*-\s*\d{1,2}){5})\s+C\((\d{1,2})\)\s+R\((\d)\)\s*$/.exec(w.raw_combination||'');
 if(!raw||Number(raw[2])!==w.complementary||Number(raw[3])!==w.reintegro||raw[1].split('-').map(Number).sort((a,b)=>a-b).join(',')!==w.numbers.slice().sort((a,b)=>a-b).join(','))return pending('Caballo o reintegro no corroborado en la combinación original.');
 const money=p=>/^\d+(?:\.\d{1,2})?$/.test(String(p?.amount_eur))&&Number.isSafeInteger(Math.round(Number(p.amount_eur)*100))?Math.round(Number(p.amount_eur)*100):null;
 const rows=draw.prizes.filter(p=>p?.product==='LOTU'),labels=[/6\s*Números\s*\+\s*Caballo/i,/\(6\s*Números\)/i,/5\s*Números\s*\+\s*Caballo/i,/\(5\s*Números\)/i,/4\s*Números\s*\+\s*Caballo/i,/\(4\s*Números\)/i,/3\s*Números\s*\+\s*Caballo/i,/^Reintegro\s*$/i];
 if(rows.length!==8||rows.some((p,i)=>Number(p.category_code)!==i+1||!labels[i].test(p.category_label||'')||money(p)===null||!/^\d+$/.test(String(p.winners))||Number(p.winners)===0&&money(p)>0||i<7&&money(p)>0&&money(p)<150)||money(rows[7])!==rule.unitCents)return pending('Categorías o importes oficiales incoherentes.',draw);
 const archived=lototurfRaceEvidence(r.drawDate,w.complementary);
 if(archived.status==='conflict')return pending('La documentación hípica contradice el escrutinio oficial.',draw);
 const evidence=raceEvidence[r.drawDate]??archived.evidence,hasEvidence=evidence!=null;
 if(hasEvidence&&(!lototurfInts(evidence.participants,1,12,1,12)||!lototurfInts(evidence.winners,1,12,1,12)||!evidence.winners.includes(w.complementary)||!evidence.winners.every(n=>evidence.participants.includes(n))))return pending('Datos de carrera incoherentes.',draw);
 const counts=Array(8).fill(0),rowPrizes=[];let uncertain=0;
 for(const [index,b] of bets.entries()){
  const hits=b.main.filter(n=>w.numbers.includes(n)).length;
  if(hits<3)continue;
  const horse=hasEvidence?effectiveLototurfHorse(b.horse,evidence.participants):b.horse===w.complementary?b.horse:null;
  if(horse===null){uncertain++;continue;}
  const category=lototurfCategory(hits,hasEvidence?evidence.winners.includes(horse):true);
  if(category!==null){counts[category]++;if(r.modality!=='multiple')rowPrizes.push({index:index+1,cents:money(rows[category-1])});}
 }
 const components=[];for(let i=1;i<=7;i++)if(counts[i])components.push({label:counts[i]+' × '+rows[i-1].category_label.trim()+(money(rows[i-1])===0?' · sin premio abonable':''),count:counts[i],amount:counts[i]*money(rows[i-1])/100});
 if(r.complements.reintegro===w.reintegro){
  const cents=bets.length*rule.unitCents;
  if(r.amountCents!==null&&r.amountCents!==cents)return pending('El importe indicado no coincide con la tarifa; reintegro pendiente de verificar.',draw,components);
  components.push({label:'Reintegro del resguardo',amount:cents/100});
 }
 if(uncertain)return pending((archived.status==='partial'?'Programa oficial archivado, pero falta la confirmación final de participantes y posibles empates de la cuarta carrera.':'Falta contrastar participantes y retiradas de la cuarta carrera.')+' '+uncertain+' combinaciones pendientes. Se muestran únicamente importes parciales; no es un resultado definitivo.',draw,components);
 const cents=components.reduce((n,c)=>n+Math.round(c.amount*100),0);
 return {state:cents>0?'won':components.length?'matched_unpaid':'lost',prize:cents/100,draw,components,rowPrizes,message:'Estimación con el escrutinio oficial. No verifica la autenticidad del resguardo.'};
}
;
// Normas 3,4,6,9,10: six rows; fifth-race positions must be distinct.
function quintupleCount(p){return p.slice(0,4).reduce((n,a)=>n*a.length,1)*(p[4].length*p[5].length-p[4].filter(n=>p[5].includes(n)).length);}
function validateQuintuple(r){
 const errors=[],p=r?.picks;
 if(!['simple','multiple'].includes(r?.modality)||!Array.isArray(p)||p.length!==6||p.some(a=>!hipicaDorsals(a,20)||r.modality==='simple'&&a.length!==1))errors.push('Completa las seis filas de dorsales (1 a 20).');
 const count=errors.length?null:quintupleCount(p);
 if(count!==null&&(count<1||count>65535||r.modality==='multiple'&&!p.some(a=>a.length>1)))errors.push('Número de combinaciones inválido: excluye el mismo caballo como primero y segundo (máximo 65.535).');
 if(!LotoScanRules.dateOf(r?.drawDate)||r.drawCount!==1||r.subscription!==0)errors.push('Indica la fecha de una única jornada.');
 if(r?.amountCents!==null&&(!Number.isSafeInteger(r.amountCents)||r.amountCents<0))errors.push('Importe no válido.');
 return {ready:!errors.length,errors,count};
}
function quintuplePrice(r){const v=validateQuintuple(r);if(!v.ready)return null;if(r.amountCents!==null)return {cents:r.amountCents,source:'manual'};const rule=LotoScanRules.at('quintuple',r.drawDate);return rule?{cents:v.count*rule.unitCents,source:'tariff'}:null;}
function quintupleCategory(hits,second){return hits===5?(second?2:3):hits===4?(second?4:5):0;}
function settleQuintuple(r,history,archive=HIPICA_DOCUMENTS){
 const pending=(message,draw=null,components=[])=>({state:'pending',message,draw,components}),v=validateQuintuple(r);
 if(!v.ready)return {state:'review',message:v.errors.join(' '),components:[]};
 const draw=history?.[r.drawDate],w=draw?.result,win=w?.races,second=w?.second_fifth_race;
 if(!LotoScanRules.at('quintuple',r.drawDate)||!draw||draw.source?.provider!=='SELAE'||draw.draw?.game_id!=='QUPL'||draw.draw.date!==r.drawDate||!Array.isArray(draw.issues)||draw.issues.length||!Array.isArray(win)||win.length!==5||win.some(n=>!Number.isInteger(n)||n<1||n>20)||!Number.isInteger(second)||second<1||second>20||second===win[4]||!Array.isArray(draw.prizes))return pending('Escrutinio no disponible o incompleto.');
 const raw=/^\s*(\d{1,2}(?:\s*-\s*\d{1,2}){4})\s+C\((\d{1,2})\)\s*$/.exec(w.raw_combination||'');
 if(!raw||raw[1].split('-').map(Number).join(',')!==win.join(',')||Number(raw[2])!==second)return pending('Combinación original incoherente.');
 const money=p=>/^\d+(?:\.\d{1,2})?$/.test(String(p?.amount_eur))&&Number.isSafeInteger(Math.round(Number(p.amount_eur)*100))?Math.round(Number(p.amount_eur)*100):null;
 const rows=draw.prizes.filter(p=>p?.product==='QUPL');
 // Normas 6 y 7: verify the official category meaning, not only its number.
 const labels=[/^Especial\b/i,/^1ª\s*\(5\s+Caballos\s+Gan\s*\+\s*2[º°]\s+de\s+5ª\s*Carrera\)/i,/^2ª\s*\(5\s+Caballos\s+Ganadores\)/i,/^3ª\s*\(4\s+Caballos\s+Gan\s*\+\s*2[º°]\s+de\s+5ª\s*Carrera\)/i,/^4ª\s*\(4\s+Caballos\s+Ganadores\)/i];
 if(rows.length!==5||rows.some((p,i)=>Number(p.category_code)!==i+1||!labels[i].test(String(p.category_label||'').trim())||money(p)===null||!/^\d+$/.test(String(p.winners))||Number(p.winners)===0&&money(p)>0||i>0&&money(p)>0&&money(p)<150)||Number(rows[0].winners)>1||money(rows[0])>0&&Number(rows[1].winners)===0)return pending('Categorías o importes oficiales incoherentes.',draw);
 const recs=win.map((_,i)=>hipicaRaceRecord(r.drawDate,i+1,archive));
 // Only final official race records may resolve a nonmatching pick. Programs are preliminary.
 for(let i=0;i<5;i++){const f=recs[i]?.final;if(f&&(!f.winners.includes(win[i])||i===4&&(!f.participants.includes(second)||!hipicaDorsals(f.second,20)||!f.second.includes(second)||f.second.some(n=>!f.participants.includes(n)))))return pending('Documentación final de carrera incoherente.',draw);}
 // Unlike Lototurf (norm 22.2), Quíntuple Plus norm 10.2 refers to
 // withdrawn programmed horses, not arbitrary dorsals absent from the race.
 // When the final record is available, don't turn an unverified pick into a winner.
 const invalidDorsals=[];
 for(let i=0;i<6;i++){
  const race=Math.min(i,4)+1,final=recs[race-1]?.final;
  if(final)for(const dorsal of r.picks[i])if(!final.participants.includes(dorsal)&&!final.withdrawn.includes(dorsal))invalidDorsals.push({race,dorsal,position:i===5?2:1});
 }
 if(invalidDorsals.length)return {state:'review',draw,components:[],invalidDorsals,message:'Dorsales no acreditados como participantes o retirados: '+invalidDorsals.map(x=>'carrera '+x.race+(x.race===5?(x.position===2?' (2.º)':' (1.º)'):'')+', dorsal '+x.dorsal).join('; ')+'. Revisa los datos del resguardo.'};
 const counts=Array(6).fill(0);let uncertain=0;
 const visit=(p,i)=>{if(i<6){for(const n of r.picks[i])if(i!==5||p[4]!==n)visit([...p,n],i+1);return;}
  let hits=0,unknown=0;for(let j=0;j<4;j++){const f=recs[j]?.final;if(f){const eff=hipicaPredecessor(p[j],f.participants,20);if(f.winners.includes(eff))hits++;}else if(p[j]===win[j])hits++;else unknown++;}
  const f=recs[4]?.final;let h5,s2;
  if(f){const pair=hipicaFifthPair(p[4],p[5],f.participants);if(!pair){uncertain++;return;}h5=Number(f.winners.includes(pair[0]));s2=Number(f.second.includes(pair[1]));}
  else {h5=p[4]===win[4]?1:null;s2=p[5]===second?1:null;}
  const possible=new Set();for(let n=hits;n<=hits+unknown;n++)for(const a of h5===null?[0,1]:[h5])for(const b of s2===null?[0,1]:[s2])possible.add(quintupleCategory(n+a,b));
  if(possible.size!==1){uncertain++;return;}counts[[...possible][0]]++;
 };visit([],0);
 const components=[];for(let i=2;i<=5;i++)if(counts[i])components.push({label:counts[i]+' × '+rows[i-1].category_label.trim()+(money(rows[i-1])===0?' · sin premio abonable':''),count:counts[i],amount:counts[i]*money(rows[i-1])/100});
 if(uncertain)return pending(uncertain+' combinaciones pendientes: faltan participantes efectivos, retiradas o empates. Importes parciales, no definitivos.',draw,components);
 if(counts[2]&&money(rows[0])>0)return pending('Coincidencia de primera categoría. El especial depende del resguardo único premiado; falta confirmar su titularidad y validez.',draw,components);
 const cents=components.reduce((n,c)=>n+Math.round(c.amount*100),0);
 return {state:cents>0?'won':components.length?'matched_unpaid':'lost',prize:cents/100,draw,components,message:'Estimación con el escrutinio oficial; no acredita el derecho de cobro.'};
}
;
// Snapshot of the existing production prize engine. Isolated; no fixture initialization.
const NationalEngine=(()=>{const LNAC_DRAWS_066={};
function calcLNAC82(d,n,serie=null,fraccion=null){
 const require=(ok)=>{if(!ok)throw Error('Datos incompletos o incompatibles del modelo 82')};
 const num=(x,k)=>typeof x==='string'&&new RegExp('^[0-9]{'+k+'}$').test(x);
 require(d?.modelDraw===82&&d.precioDecimo===15&&num(n,5));
 const a=d.primerPremio.decimo,b=d.segundoPremio.decimo,e=d.premioEspecial;
 require(num(a,5)&&num(b,5)&&a!==b);
 require(['tercerosPremios','cuartosPremios','quintosPremios','extraccionesDeCincoCifras'].every(k=>Array.isArray(d[k])&&!d[k].length));
 const valid=x=>Number.isInteger(x)&&x>=1&&x<=10;
 require(e?.numero===a&&valid(e.serie)&&valid(e.fraccion));
 const groups=[['Cuatro',4,5,37500],['Tres',3,15,7500],['Dos',2,2,3000]];
 for(const [key,k,count,v] of groups){const rows=d['extraccionesDe'+key+'Cifras'];require(Array.isArray(rows)&&rows.length===count&&rows.every(x=>num(x.decimo,k)&&x.prize===v))}
 require(Array.isArray(d.reintegros)&&d.reintegros.length===3&&new Set(d.reintegros.map(x=>x.decimo)).size===3&&d.reintegros.every(x=>num(x.decimo,1)&&x.prize===1500)&&d.reintegros.some(x=>x.decimo===a.slice(-1)));
 function base(n){
  const hits=[];const add=(label,cents)=>{if(cents>0)hits.push({label,cents})};
  for(const [i,x] of [a,b].entries()){
   const label=i?'segundo':'primero';
   if(n===x)add(i?'Segundo premio':'Primer premio',i?2500000:13000000);
   if(n!==x&&n.slice(0,3)===x.slice(0,3))add('Centena '+label,7500);
   if([1,99999].includes((Number(n)-Number(x)+100000)%100000))add('Aproximación '+label,i?153250:240000);
  }
  for(const [key,k,count,v] of groups){const matches=d['extraccionesDe'+key+'Cifras'].filter(x=>x.decimo===n.slice(-k)).length;add('Extracción '+k+' cifras',matches*v)}
  for(const k of [2,3])if(n!==a&&n.slice(-k)===a.slice(-k))add('Terminación '+k+' cifras del primero',7500);
  add('Reintegro',1500*(d.reintegros.filter(x=>x.decimo===n.slice(-1)).length-(n===a?1:0)));
  return hits;
 }
 const total=h=>h.reduce((s,x)=>s+x.cents,0);
 require(total(base(a))===d.primerPremio.prize&&total(base(b))===d.segundoPremio.prize&&total(base(a))+1487000000===e.premio);
 const hits=base(n);
 if((serie!==null&&!valid(serie))||(fraccion!==null&&!valid(fraccion)))throw Error('Número, serie o fracción incorrectos');
 if(n===a){
  if((serie===null||fraccion===null)&&(serie===null||serie===e.serie)&&(fraccion===null||fraccion===e.fraccion))throw Error('Indica serie y fracción para comprobar el premio especial');
  if(serie===e.serie&&fraccion===e.fraccion)hits.push({label:'Premio especial',cents:1487000000});
 }
 return {amount:total(hits)/100,components:hits.map(x=>({label:x.label,amount:x.cents/100}))};
}

function calculateLNAC112Core(d,n){
 if(!/^[0-9]{5}$/.test(n)||d?.modelDraw!==112)throw Error('Datos no compatibles');
 const p=[d.primerPremio,d.segundoPremio,...d.tercerosPremios];
 if(p.length!==3||new Set(p.map(x=>x.decimo)).size!==3||p.some(x=>!/^\d{5}$/.test(x.decimo)))throw Error('Premios incompletos');
 const f=p[0].decimo,h=[];
 const add=(label,c)=>{if(c>0)h.push({label,amount:c/100})};
 const five=new Set(d.extraccionesDeCincoCifras.map(x=>x.decimo));
 if(five.size!==12||[...five].some(x=>!/^\d{5}$/.test(x)))throw Error('Extracciones incompletas');
 if(five.has(n))add('Extracción 5 cifras',750000);
 for(const [key,k,v,count] of [['Cuatro',4,37500,4],['Tres',3,7500,11],['Dos',2,3000,5]]){
  const rows=d['extraccionesDe'+key+'Cifras'].filter(x=>x.prize===v);
  if(rows.length!==count||rows.some(x=>!(new RegExp('^[0-9]{'+k+'}$')).test(x.decimo)))throw Error('Extracciones incompletas');
  for(const x of rows)if(n.slice(-k)===x.decimo)add('Extracción '+k+' cifras',v);
 }
 if(d.reintegros.length!==3||d.reintegros.some(x=>!/^\d$/.test(x.decimo))||!d.reintegros.some(x=>x.decimo===f.slice(-1)))throw Error('Reintegros incompletos');
 let rein=d.reintegros.filter(x=>x.decimo===n.slice(-1)).length-(n===f?1:0);
 add('Reintegro',rein*1500);
 for(let i=0;i<3;i++){
  const x=p[i].decimo,label=['primer','segundo','tercer'][i];
  if(n===x)add(['Primer premio','Segundo premio','Tercer premio'][i],[15000000,3000000,1500000][i]);
  if(n!==x&&n.slice(0,3)===x.slice(0,3))add('Centena '+label,7500);
  if([1,99999].includes((Number(n)-Number(x)+100000)%100000))add('Aproximación '+label,[210000,120000,62250][i]);
 }
 if(n!==f&&n.slice(-3)===f.slice(-3))add('Terminación 3 cifras del primero',7500);
 if(n!==f&&n.slice(-2)===f.slice(-2))add('Terminación 2 cifras del primero',3000);
 return {amount:Math.round(h.reduce((s,x)=>s+x.amount,0)*100)/100,components:h};
}
function calcLNAC112(d,n){
 const valid=(x,w)=>x&&typeof x.decimo==='string'&&new RegExp('^[0-9]{'+w+'}$').test(x.decimo)&&Number.isSafeInteger(x.prize)&&x.prize>0;
 if(d?.modelDraw!==112||d.precioDecimo!==15||d.premioEspecial!==null)throw Error('Modelo 112 incompatible');
 if(!Array.isArray(d.tercerosPremios)||d.tercerosPremios.length!==1)throw Error('Tercer premio incompleto');
 const majors=[d.primerPremio,d.segundoPremio,d.tercerosPremios[0]];
 if(!majors.every(x=>valid(x,5))||new Set(majors.map(x=>x.decimo)).size!==3)throw Error('Premios principales inválidos');
 for(const k of ['cuartosPremios','quintosPremios'])if(!Array.isArray(d[k])||d[k].length)throw Error(k+' incompatible');
 for(const [k,w,count,amount] of [['extraccionesDeCuatroCifras',4,4,37500],['extraccionesDeTresCifras',3,11,7500],['extraccionesDeDosCifras',2,5,3000],['reintegros',1,3,1500]]){
  if(!Array.isArray(d[k])||d[k].length!==count||!d[k].every(x=>valid(x,w)&&x.prize===amount))throw Error(k+' inválido');
 }
 if(new Set(d.reintegros.map(x=>x.decimo)).size!==3||!d.reintegros.some(x=>x.decimo===majors[0].decimo.slice(-1)))throw Error('Reintegros incoherentes');
 if(!Array.isArray(d.extraccionesDeCincoCifras)||d.extraccionesDeCincoCifras.length!==24||!d.extraccionesDeCincoCifras.every(x=>valid(x,5)))throw Error('Extracciones de cinco cifras incompletas');
 const groups=new Map();
 for(const x of d.extraccionesDeCincoCifras){if(!groups.has(x.decimo))groups.set(x.decimo,[]);groups.get(x.decimo).push(x.prize)}
 if(groups.size!==12||majors.some(x=>groups.has(x.decimo)))throw Error('Extracciones de cinco cifras incoherentes');
 for(const [number,amounts] of groups){
  const expected=Math.round(calculateLNAC112Core(d,number).amount*100);
  if(amounts.length!==2||!amounts.includes(750000)||!amounts.includes(expected))throw Error('Importe de extracción de cinco cifras incoherente');
 }
 for(const x of majors)if(Math.round(calculateLNAC112Core(d,x.decimo).amount*100)!==x.prize)throw Error('Importe de premio principal incoherente');
 return calculateLNAC112Core(d,n);
}
function prepare101(d){
 const valid=(x,k)=>typeof x?.decimo==='string'&&new RegExp('^\\d{'+k+'}$').test(x.decimo);
 if(d?.modelDraw!==101||d.precioDecimo!==12||d.premioEspecial!==null||!Array.isArray(d.tercerosPremios)||d.tercerosPremios.length!==1)throw Error('Modelo incompleto');
 const p=[d.primerPremio,d.segundoPremio,d.tercerosPremios[0]];
 if(!p.every(x=>valid(x,5))||new Set(p.map(x=>x.decimo)).size!==3)throw Error('Premios principales');
 for(const k of ['cuartosPremios','quintosPremios','extraccionesDeCincoCifras'])if(!Array.isArray(d[k])||d[k].length)throw Error(k);
 const groups=[['extraccionesDeCuatroCifras',4,5,30000],['extraccionesDeTresCifras',3,11,6000],['extraccionesDeDosCifras',2,9,2400],['reintegros',1,3,1200]];
 for(const [k,w,count,amount] of groups)if(!Array.isArray(d[k])||d[k].length!==count||!d[k].every(x=>valid(x,w)&&x.prize===amount))throw Error(k);
 const nums=p.map(x=>x.decimo), first=nums[0], refunds=d.reintegros.map(x=>x.decimo); const idx=refunds.indexOf(first.slice(-1));if(idx<0||new Set(refunds).size!==3)throw Error('Reintegro primero');refunds.splice(idx,1);
 function calc(n){if(typeof n!=='string'||!/^\d{5}$/.test(n))return null;const hits=[];const add=(label,cents)=>hits.push({label,cents});
 nums.forEach((v,i)=>{if(n===v)add('Premio '+(i+1),[10000000,2500000,500000][i]);else {if(n.slice(0,3)===v.slice(0,3))add('Centena '+(i+1),6000);if(i<2&&[1,99999].includes((Number(n)-Number(v)+100000)%100000))add('Aproximación '+(i+1),[173000,90800][i]);}});
 if(n!==first)for(const [w,a] of [[3,6000],[2,2400],[1,1200]])if(n.slice(-w)===first.slice(-w))add('Terminación primero '+w,a);
 for(const [k,w,,a] of groups.slice(0,3))for(const x of d[k])if(n.endsWith(x.decimo))add('Extracción '+w,a);
 for(const r of refunds)if(n.endsWith(r))add('Reintegro adicional',1200);
 return {cents:hits.reduce((s,h)=>s+h.cents,0),hits};}
 if(p.some(x=>calc(x.decimo).cents!==x.prize))throw Error('Importes principales incoherentes');return calc;
}
function calc101(d,n){try{return prepare101(d)(n)}catch{return null}}

'use strict';
function prepare105(d){
 const valid=(x,w)=>typeof x?.decimo==='string'&&new RegExp('^\\d{'+w+'}$').test(x.decimo);
 if(d?.modelDraw!==105||d.precioDecimo!==20||!Array.isArray(d.tercerosPremios)||d.tercerosPremios.length!==1)throw Error('Modelo incompleto');
 const p=[d.primerPremio,d.segundoPremio,d.tercerosPremios[0]];
 if(!p.every(x=>valid(x,5))||new Set(p.map(x=>x.decimo)).size!==3)throw Error('Premios principales');
 for(const k of ['cuartosPremios','quintosPremios','extraccionesDeCincoCifras','extraccionesDeCuatroCifras'])if(!Array.isArray(d[k])||d[k].length)throw Error(k);
 const groups=[['extraccionesDeTresCifras',3,8,10000],['extraccionesDeDosCifras',2,4,4000],['reintegros',1,3,2000]];
 for(const [k,w,count,a] of groups)if(!Array.isArray(d[k])||d[k].length!==count||!d[k].every(x=>valid(x,w)&&x.prize===a))throw Error(k);
 const nums=p.map(x=>x.decimo),first=nums[0],refunds=d.reintegros.map(x=>x.decimo);
 const idx=refunds.indexOf(first.slice(-1));if(idx<0||new Set(refunds).size!==3)throw Error('Reintegro primero');refunds.splice(idx,1);
 // SELAE resultados2 special prize: numero, serie, fraccion, premio (total cents).
 const special=d.premioEspecial;
 if(special?.numero!==first||special.premio!==2000000000||!Number.isInteger(special.serie)||special.serie<1||special.serie>10||!Number.isInteger(special.fraccion)||special.fraccion<1||special.fraccion>10)throw Error('Premio especial incompleto');
 function calc(n,serie=null,fraccion=null){
 if(typeof n!=='string'||!/^\d{5}$/.test(n))return null;
 const hits=[],add=(label,cents)=>hits.push({label,cents});
 nums.forEach((v,i)=>{
 if(n===v)add('Premio '+(i+1),[20000000,6000000,2000000][i]);
 else {
 if(n.slice(0,3)===v.slice(0,3))add('Centena '+(i+1),[10000,5000,5000][i]);
 if(i<2&&[1,99999].includes((Number(n)-Number(v)+100000)%100000))add('Aproximación '+(i+1),[80000,43000][i]);
 if(i<2&&n.slice(-3)===v.slice(-3))add('Terminación '+(i+1)+' 3',10000);
 }});
 if(n!==first)for(const [w,a] of [[2,4000],[1,2000]])if(n.slice(-w)===first.slice(-w))add('Terminación primero '+w,a);
 for(const [k,w,,a] of groups.slice(0,2))for(const x of d[k])if(n.endsWith(x.decimo))add('Extracción '+w,a);
 for(const r of refunds)if(n.endsWith(r))add('Reintegro adicional',2000);
 const validPart=x=>Number.isInteger(x)&&x>=1&&x<=10;
 if((serie!==null&&!validPart(serie))||(fraccion!==null&&!validPart(fraccion)))return null;
 const specialPending=n===first&&(serie===null||fraccion===null)&&(serie===null||serie===special.serie)&&(fraccion===null||fraccion===special.fraccion);
 if(n===first&&serie===special.serie&&fraccion===special.fraccion)add('Premio especial',special.premio-20000000);
 return {cents:hits.reduce((s,h)=>s+h.cents,0),hits,specialPending};
 }
 if(p.some(x=>calc(x.decimo).cents!==x.prize))throw Error('Importes principales incoherentes');
 return calc;
}
function calc105(d,n,serie=null,fraccion=null){try{return prepare105(d)(n,serie,fraccion)}catch{return null}}

function prepare114(d) {
  const digits=(s,k)=>typeof s==='string' && s.length===k && /^[0-9]+$/.test(s);
  function item(x,k,p) {
    if(!x || !digits(x.decimo,k) || x.prize!==p) throw Error('Invalid prize');
    return x.decimo;
  }
  function group(key,k,p,count) {
    if(!Array.isArray(d[key]) || d[key].length!==count) throw Error(key);
    const ns=d[key].map(x=>item(x,k,p));
    if(key==='reintegros' && new Set(ns).size!==count) throw Error(key+' duplicates');
    return ns;
  }
  if(!d || d.modelDraw!==114 || d.drawIdSorteo!=='1333909001' ||
     String(d.nombreDelSorteo||'').trim().replace(/\s+/g,' ')!=='SORTEO EXTRAORDINARIO DE "EL NIÑO"' ||
     typeof d.fechaSorteo!=='string' || d.fechaSorteo.slice(0,10)!=='2027-01-06' ||
     d.precioDecimo!==20 || d.premioEspecial!==null) throw Error('Unsupported identity');
  const a=item(d.primerPremio,5,20000000), b=item(d.segundoPremio,5,7500000),
        c=group('tercerosPremios',5,2500000,1)[0];
  const groups=[
    ['extraccionesDeCuatroCifras',4,35000,2],
    ['extraccionesDeTresCifras',3,10000,14],
    ['extraccionesDeDosCifras',2,4000,5],
    ['reintegros',1,2000,3]
  ].map(([key,k,p,count])=>[group(key,k,p,count),p,key]);
  if(!groups[3][0].includes(a.slice(-1)) ||
     ['cuartosPremios','quintosPremios','extraccionesDeCincoCifras'].some(k=>!Array.isArray(d[k])||d[k].length))
    throw Error('Unsupported structure');
  return n=>{
    if(!digits(n,5)) throw Error('Invalid number');
    const hits=[];
    const add=(category,cents)=>hits.push({category,cents});
    [[a,20000000,100000],[b,7500000,50000],[c,2500000,31000]].forEach(([w,p,approx],i)=>{
      if(n===w){add('principal_'+i,p);return;}
      if(n.slice(0,3)===w.slice(0,3))add('centena_'+i,10000);
      if([1,99999].includes((Number(n)-Number(w)+100000)%100000))add('aproximacion_'+i,approx);
      if(i<2 && n.slice(-3)===w.slice(-3))add('terminacion3_'+i,10000);
      if(i===0 && n.slice(-2)===w.slice(-2))add('terminacion2_'+i,10000);
    });
    for(const [ns,p,key] of groups)for(const s of ns)
      if(n.endsWith(s) && !(key==='reintegros' && n===a && s===a.slice(-1)))add(key,p);
    return {cents:hits.reduce((s,h)=>s+h.cents,0),hits};
  };
}

function label114(category){
 const names=['primer','segundo','tercer'];
 const [kind,index]=category.split('_');
 const name=names[Number(index)];
 if(kind==='principal')return name[0].toUpperCase()+name.slice(1)+' premio';
 if(kind==='aproximacion')return 'Aproximación al '+name+' premio';
 if(kind==='centena')return 'Centena del '+name+' premio';
 if(kind==='terminacion3')return 'Tres últimas cifras del '+name+' premio';
 if(kind==='terminacion2')return 'Dos últimas cifras del primer premio';
 return {extraccionesDeCuatroCifras:'Extracción de cuatro cifras',extraccionesDeTresCifras:'Extracción de tres cifras',extraccionesDeDosCifras:'Extracción de dos cifras',reintegros:'Reintegro'}[category];
}
function certified114(d){
 if(d.lotoscan?.complete!==true||d.lotoscan?.publicationBlocked!==false||d.lotoscan?.officialContrast?.matched!==true||d.lotoscan?.officialContrast?.policy!=='lnac114_json_v1'||d.lotoscan?.officialContrast?.extractionCountsAndAmountsCrossChecked!==true||d.lotoscan?.officialContrast?.principalAmountsCrossChecked!==true||d.lotoscan?.officialContrast?.id!==d.drawIdSorteo||d.lotoscan?.officialContrast?.date!==d.fechaSorteo.slice(0,10))throw Error('El Niño pendiente de certificación');
 return prepare114(d);
}
function prepare113(d) {
  if (!d || d.modelDraw !== 113 || d.precioDecimo !== 20 || d.premioEspecial !== null) throw Error('Modelo 113 inválido');
  const digits=(n,k)=>typeof n==='string' && n.length===k && /^[0-9]+$/.test(n);
  function item(x,k,p){if(!x || !digits(x.decimo,k) || x.prize!==p) throw Error('Premio inválido');return x.decimo;}
  function group(key,k,p,count){const a=d[key];if(!Array.isArray(a)||a.length!==count)throw Error(key);const ns=a.map(x=>item(x,k,p));if(new Set(ns).size!==count)throw Error(key);return ns;}
  const a=item(d.primerPremio,5,20000000), b=item(d.segundoPremio,5,7500000), c=group('tercerosPremios',5,2500000,1)[0];
  if(new Set([a,b,c]).size!==3)throw Error('Duplicados');
  const groups=[['extraccionesDeCuatroCifras',4,35000,2,'Extracción de cuatro cifras'],['extraccionesDeTresCifras',3,10000,14,'Extracción de tres cifras'],['extraccionesDeDosCifras',2,4000,5,'Extracción de dos cifras'],['reintegros',1,2000,3,'Reintegro']].map(([key,k,p,count,label])=>[group(key,k,p,count),p,label]);
  if(!groups[3][0].includes(a.slice(-1))||['cuartosPremios','quintosPremios','extraccionesDeCincoCifras'].some(k=>!Array.isArray(d[k])||d[k].length))throw Error('Estructura inválida');
  return n=>{if(!digits(n,5))return null;const hits=[];const add=(label,cents)=>hits.push({label,cents});
    [[a,20000000,'primer'],[b,7500000,'segundo'],[c,2500000,'tercer']].forEach(([w,p,name],i)=>{if(n===w){add(name[0].toUpperCase()+name.slice(1)+' premio',p);return;}if(n.slice(0,3)===w.slice(0,3))add('Centena del '+name+' premio',10000);if(i<2&&[1,99999].includes((Number(n)-Number(w)+100000)%100000))add('Aproximación al '+name+' premio',i===0?120000:61000);if(i<2&&n.slice(-3)===w.slice(-3))add('Tres últimas cifras del '+name+' premio',10000);if(i===0&&n.slice(-2)===w.slice(-2))add('Dos últimas cifras del primer premio',10000);});
    for(const [ns,p,label] of groups)for(const s of ns)if(n.endsWith(s)&&!(label==='Reintegro'&&n===a&&s===a.slice(-1)))add(label,p);
    return {cents:hits.reduce((s,h)=>s+h.cents,0),hits,specialPending:false};};
}
function calc113(d,n){try{return prepare113(d)(n);}catch{return null;}}



"use strict";
const rules108={primer_premio:[1,40000000,200000],segundo_premio:[1,12500000,125000],tercer_premio:[1,5000000,96000],cuarto_premio:[2,2000000,0],quinto_premio:[8,600000,0]};
function prepare108Core(majors,pedreas){
 const keys=Object.keys(majors), valid=n=>typeof n==="string"&&/^[0-9]{5}$/.test(n);
 if(keys.length!==13||!Array.isArray(pedreas)||pedreas.length!==1794||new Set(pedreas).size!==1794||!keys.concat(pedreas).every(valid)||pedreas.some(n=>Object.hasOwn(majors,n)))throw Error("Extracciones inválidas");
 const counts={}, draws=keys.map(n=>{const a=majors[n];if(!Array.isArray(a)||a.length!==1||!Object.hasOwn(rules108,a[0].categoria))throw Error("Categoría inválida");const c=a[0].categoria;counts[c]=(counts[c]||0)+1;return {n,i:Number(n),c};});
 for(const c of Object.keys(rules108))if(counts[c]!==rules108[c][0])throw Error("Recuento inválido");
 return {draws,pedreas:new Set(pedreas)};
}
function calc108Core(prepared,n){
 if(typeof n!=="string"||!/^[0-9]{5}$/.test(n))throw Error("Número inválido");
 const i=Number(n),parts=[];
 if(prepared.pedreas.has(n))parts.push(["pedrea",10000]);
 for(const d of prepared.draws){
  const [count,base,approx]=rules108[d.c];
  if(i===d.i){parts.push([d.c,base]);continue;}
  if(approx){
   if((i+1)%100000===d.i||(i+99999)%100000===d.i)parts.push(["aproximacion_"+d.c,approx]);
   if(i%100===d.i%100)parts.push(["terminacion_"+d.c,10000]);
  }
  if(d.c!=="quinto_premio"&&Math.floor(i/100)===Math.floor(d.i/100))parts.push(["centena_"+d.c,10000]);
  if(d.c==="primer_premio"&&i%10===d.i%10)parts.push(["reintegro",2000]);
 }
 return {cents:parts.reduce((s,p)=>s+p[1],0),parts};
}


const cache108=new WeakMap();
function prepare108(d){
 if(cache108.has(d))return cache108.get(d);
 if(d.modelDraw!==108||d.precioDecimo!==20||d.lotoscan?.complete!==true||d.lotoscan?.pedreaCount!==1794||d.lotoscan?.extractionCount!==1807||d.premioEspecial!==null)throw Error('Navidad pendiente');
 if(['extraccionesDeCuatroCifras','extraccionesDeTresCifras','extraccionesDeDosCifras'].some(k=>!Array.isArray(d[k])||d[k].length)||!Array.isArray(d.reintegros)||d.reintegros.length!==1||d.reintegros[0].decimo!==d.primerPremio?.decimo?.slice(-1)||d.reintegros[0].prize!==2000)throw Error('Estructura de Navidad incoherente');
 const majors={};
 for(const [key,c] of Object.entries({primerPremio:'primer_premio',segundoPremio:'segundo_premio',tercerosPremios:'tercer_premio',cuartosPremios:'cuarto_premio',quintosPremios:'quinto_premio'})){
  for(const x of (Array.isArray(d[key])?d[key]:[d[key]])){if(!x||Object.hasOwn(majors,x.decimo))throw Error('Premio inválido');majors[x.decimo]=[{categoria:c}];}
 }
 const pedreas=d.extraccionesDeCincoCifras.map(x=>{if(x.prize!==10000)throw Error('Pedrea inválida');return x.decimo;});
 const p=prepare108Core(majors,pedreas);
 // The official major amounts include applicable supplementary prizes.
 for(const key of ['primerPremio','segundoPremio','tercerosPremios','cuartosPremios','quintosPremios']){
  for(const x of (Array.isArray(d[key])?d[key]:[d[key]])){
   if(!Number.isSafeInteger(x.prize)||x.prize!==calc108Core(p,x.decimo).cents)throw Error('Importe principal de Navidad incoherente');
  }
 }
 cache108.set(d,p);return p;
}
function label108(c){
 if(c==='pedrea')return 'Pedrea';if(c==='reintegro')return 'Reintegro';
 const names={primer_premio:'primer premio',segundo_premio:'segundo premio',tercer_premio:'tercer premio',cuarto_premio:'cuarto premio',quinto_premio:'quinto premio'};
 for(const [prefix,label] of [['aproximacion_','Aproximación al '],['centena_','Centena del '],['terminacion_','Dos últimas cifras del ']])if(c.startsWith(prefix))return label+names[c.slice(prefix.length)];
 const n=names[c];return n.charAt(0).toUpperCase()+n.slice(1);
}

function validateOrdinaryLNAC066(d){
 if(!d||!['J','S'].includes(d.tipoSorteoGeneral)||d.premioEspecial!=null)throw Error('Sorteo especial o formato no compatible');
 const price=d.tipoSorteoGeneral==='J'?3:6;
 if(d.modelDraw!=null&&d.modelDraw!==(price===3?88:102))throw Error('Modelo ordinario incompatible');
 if(Number(d.precioDecimo)!==price)throw Error('Precio de décimo no compatible');
 if(['tercerosPremios','cuartosPremios','quintosPremios','extraccionesDeCincoCifras'].some(k=>!Array.isArray(d[k])||d[k].length))throw Error('Categorías no ordinarias');
 const valid=(x,width)=>x&&typeof x.decimo==='string'&&new RegExp('^[0-9]{'+width+'}$').test(x.decimo)&&Number.isSafeInteger(x.prize)&&x.prize>0;
 const groups={extraccionesDeCuatroCifras:[4,4,price*2500],extraccionesDeTresCifras:[3,price===3?7:10,price*500],extraccionesDeDosCifras:[2,9,price*200],reintegros:[1,3,price*100]};
 for(const [key,[width,count,amount]] of Object.entries(groups)){
  if(!Array.isArray(d[key])||d[key].length!==count)throw Error(key+' ausente');
  for(const x of d[key])if(!valid(x,width)||x.prize!==amount)throw Error(key+' inválido');
 }
 if(!valid(d.primerPremio,5)||!valid(d.segundoPremio,5)||d.primerPremio.decimo===d.segundoPremio.decimo)throw Error('Premios principales inválidos');
 if(new Set(d.reintegros.map(x=>x.decimo)).size!==3||!d.reintegros.some(x=>x.decimo===d.primerPremio.decimo.slice(-1)))throw Error('Reintegros incoherentes');
 // Major prizes already include published accumulations; reject impossible bounds.
 for(const [key,base] of [['primerPremio',price*1000000],['segundoPremio',price*200000]]){
  const x=d[key],delta=x.prize-base;
  const maxExtra=Object.keys(groups).reduce((sum,k)=>sum+d[k].filter(y=>x.decimo.endsWith(y.decimo)).reduce((a,y)=>a+y.prize,0),0)
   +(key==='segundoPremio'?(price===3?7500:0)+price*500+price*200+price*1000+(price===3?120000:100000):price*1000+(price===3?74700:55400));
  if(delta<0||delta>maxExtra||delta%100!==0)throw Error(key+' importe incoherente');
 }
 const date=String(d.fechaSorteo||'').slice(0,10);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Fecha no válida');
 return date;
}
function registerLNAC066(d){
 if(d?.modelDraw===108){prepare108(d);const date=String(d.fechaSorteo||'').slice(0,10);if(!/^\d{4}-12-22$/.test(date))throw Error('Fecha inválida');LNAC_DRAWS_066[date]=d;return date;}
 if(d?.modelDraw===114){certified114(d);const date=d.fechaSorteo.slice(0,10);LNAC_DRAWS_066[date]=d;return date;}
 if(d?.modelDraw===113){prepare113(d);const date=String(d.fechaSorteo||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Fecha no válida');LNAC_DRAWS_066[date]=d;return date;}
 if(d?.modelDraw===105){prepare105(d);const date=String(d.fechaSorteo||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Fecha no válida');LNAC_DRAWS_066[date]=d;return date;}
 if(d?.modelDraw===101){prepare101(d);const date=String(d.fechaSorteo||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Fecha no válida');LNAC_DRAWS_066[date]=d;return date;}
 if(d?.modelDraw===82){calcLNAC82(d,d.primerPremio.decimo,1,1);const date=String(d.fechaSorteo||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Fecha no válida');LNAC_DRAWS_066[date]=d;return date;}
 if(d?.modelDraw===112){calcLNAC112(d,'00000');const date=String(d.fechaSorteo||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Fecha no válida');LNAC_DRAWS_066[date]=d;return date;}
 const date=validateOrdinaryLNAC066(d);
 LNAC_DRAWS_066[date]=d;return date;
}
function normalizeLNACSpecialPart(x){
 if(x==null||(typeof x==='string'&&x.trim()===''))return null;
 if((typeof x!=='string'&&typeof x!=='number')||!/^\d{1,2}$/.test(String(x).trim()))throw Error('Número, serie o fracción incorrectos');
 const n=Number(x);
 if(!Number.isInteger(n)||n<1||n>10)throw Error('Número, serie o fracción incorrectos');
 return n;
}
function calcLNAC066(d,number,series,fraction){
 if(d?.modelDraw===108){const r=calc108Core(prepare108(d),number);return {amount:r.cents/100,components:r.parts.map(([c,v])=>({label:label108(c),amount:v/100}))};}
 if(d?.modelDraw===114){const r=certified114(d)(number);return {amount:r.cents/100,components:r.hits.map(x=>({label:label114(x.category),amount:x.cents/100}))};}
 if(d?.modelDraw===113){const r=prepare113(d)(number);if(!r)throw Error('Número incorrecto');return {amount:r.cents/100,components:r.hits.map(x=>({label:x.label,amount:x.cents/100}))};}
 if(d?.modelDraw===105){const r=prepare105(d)(number,normalizeLNACSpecialPart(series),normalizeLNACSpecialPart(fraction));if(!r)throw Error('Número, serie o fracción incorrectos');if(r.specialPending)throw Error('Indica serie y fracción para comprobar el premio especial');return {amount:r.cents/100,components:r.hits.map(x=>({label:x.label,amount:x.cents/100}))};}
 if(d?.modelDraw===101){const r=prepare101(d)(number);if(!r)throw Error('Número incorrecto');return {amount:r.cents/100,components:r.hits.map(x=>({label:x.label,amount:x.cents/100}))};}
 if(d?.modelDraw===82)return calcLNAC82(d,number,normalizeLNACSpecialPart(series),normalizeLNACSpecialPart(fraction));
 if(d?.modelDraw===112)return calcLNAC112(d,number);
 validateOrdinaryLNAC066(d);
 if(!/^[0-9]{5}$/.test(number))throw Error('Número de décimo incorrecto');
 const price=d.tipoSorteoGeneral==='J'?3:6;
 const first=d.primerPremio,second=d.segundoPremio;
 for(const [label,x] of [['Primer premio',first],['Segundo premio',second]]){
  if(number===x.decimo)return {amount:Number(x.prize)/100,components:[{label,amount:Number(x.prize)/100}]};
 }
 const hits=[];
 function add(label,cents){if(cents>0)hits.push({label,amount:cents/100})}
 const a=Number(number);
 for(const [kind,x] of [['primero',first],['segundo',second]]){
  const b=Number(x.decimo);
  if(a===(b+99999)%100000||a===(b+1)%100000)add('Aproximación '+kind,kind==='primero'?(price===6?100000:120000):(price===6?55400:74700));
  if(Math.floor(a/100)===Math.floor(b/100))add('Centena '+kind,kind==='primero'||price===6?3000:1500);
 }
 if(price===3&&number.slice(-4)===first.decimo.slice(-4))add('Terminación 4 cifras del primero',7500);
 if(number.slice(-3)===first.decimo.slice(-3))add('Terminación 3 cifras del primero',price===6?3000:1500);
 if(number.slice(-2)===first.decimo.slice(-2))add('Terminación 2 cifras del primero',price===6?1200:600);
 for(const [key,width] of [['extraccionesDeCuatroCifras',4],['extraccionesDeTresCifras',3],['extraccionesDeDosCifras',2],['reintegros',1]]){
  for(const x of d[key])if(number.slice(-width)===x.decimo)add(key==='reintegros'?'Reintegro':`Extracción ${width} cifras (${x.decimo})`,Number(x.prize));
 }
 return {amount:hits.reduce((s,x)=>s+x.amount,0),components:hits};
}

return {calc:calcLNAC066,register:registerLNAC066};})();
function validateNational(r){
 const errors=[];
 if(typeof r?.number!=='string'||!/^[0-9]{5}$/.test(r.number))errors.push('Introduce las cinco cifras.');
 if(r?.drawCode!=null&&(typeof r.drawCode!=='string'||!/^\d{3}$/.test(r.drawCode)||Number(r.drawCode)<1))errors.push('Código de sorteo inválido.');
 if(r?.productId!=null&&![5,10].includes(r.productId))errors.push('Producto no reconocido.');
 if(!LotoScanRules.dateOf(r?.drawDate)||r.drawCount!==1||r.subscription!==0)errors.push('Indica la fecha de un sorteo.');
 if(!Number.isInteger(r?.fractionCount)||r.fractionCount<1||r.fractionCount>10)errors.push('Cantidad de décimos inválida.');
 if(r?.printed&&String(r.drawDate||'').slice(3,4)!==r.printedYearDigit)errors.push('El año indicado no coincide con la última cifra codificada.');
 if(r?.printed&&(r.printedDrawId!=null||r.printedModel!=null)&&(!/^\d{10}$/.test(String(r.printedDrawId||''))||String(r.printedDrawId).slice(-3)!==r.drawCode||!Number.isSafeInteger(r.printedModel)||r.printedModel<=0||!Number.isSafeInteger(r.estimatedUnitCents)||r.estimatedUnitCents<=0))errors.push('Identidad del sorteo impreso inválida.');
 if(r?.series!==null&&(!Number.isInteger(r.series)||r.series<1||r.series>9999))errors.push('Serie inválida.');
 if(r?.fractions!==null&&(!Array.isArray(r.fractions)||r.fractions.length!==r.fractionCount||new Set(r.fractions).size!==r.fractions.length||r.fractions.some(n=>!Number.isInteger(n)||n<1||n>10)))errors.push('El número de fracciones seleccionadas debe coincidir con la cantidad de décimos.');
 if(r?.amountCents!==null&&(!Number.isSafeInteger(r.amountCents)||r.amountCents<0))errors.push('Importe inválido.');
 return {ready:!errors.length,errors};
}
;
// New receipts retain official draw identity; old receipts keep their original guards.
function printedNationalMatches(r,d){
 if(!r.printed)return true;
 if(r.printedDrawId!=null||r.printedModel!=null){
  return /^\d{10}$/.test(String(r.printedDrawId||''))&&r.printedDrawId===String(d.drawIdSorteo)&&r.printedModel===d.modelDraw&&Number.isSafeInteger(r.estimatedUnitCents)&&r.estimatedUnitCents>0&&r.estimatedUnitCents===Math.round(d.precioDecimo*100);
 }
 return (r.estimatedUnitCents===300&&d.modelDraw===88&&d.precioDecimo===3)||(r.estimatedUnitCents===600&&d.modelDraw===102&&d.precioDecimo===6)||(r.estimatedUnitCents===2000&&d.modelDraw===108&&d.precioDecimo===20);
}
function nationalIdentity(r,d){
 if(!d||String(d.fechaSorteo||'').slice(0,10)!==r.drawDate||!/^\d{10}$/.test(String(d.drawIdSorteo||'')))return false;
 if(r.drawCode!==null&&r.drawCode!==undefined&&Number(r.drawCode)!==Number(String(d.drawIdSorteo).slice(-3)))return false;
 if(d.modelDraw===88&&r.productId===5||d.modelDraw===102&&r.productId===10)return false;
 if(!printedNationalMatches(r,d))return false;
 return [88,102,82,101,105,108,112,113,114].includes(d.modelDraw);
}
function settleNational(r,d){
 const pending=message=>({state:'pending',message,draw:null,components:[]});
 const v=validateNational(r);if(!v.ready)return pending(v.errors.join(' '));
 if(!nationalIdentity(r,d))return pending('Sorteo sin histórico validado o identificador incompatible.');
 if(!printedNationalMatches(r,d))return pending('El modelo no coincide con el décimo impreso reconocido.');
 try{
  NationalEngine.register(d);
  // Same number, same series; an unspecified fraction is never guessed.
  // When the whole series is held, all ten fractions are known.
  const fractions=r.fractions??(r.fractionCount===10?Array.from({length:10},(_,i)=>i+1):Array(r.fractionCount).fill(null));
  const map=new Map();let total=0;
  for(const fraction of fractions){
   const result=NationalEngine.calc(d,r.number,r.series,fraction);
   const cents=Math.round(result.amount*100);if(!Number.isSafeInteger(cents)||cents<0)throw Error('Importe incompatible');
   total+=cents;
   for(const c of result.components){const a=Math.round(c.amount*100);if(!Number.isSafeInteger(a)||a<0)throw Error('Desglose inválido');map.set(c.label,(map.get(c.label)||0)+a);}
  }
  if(!Number.isSafeInteger(total)||[...map.values()].reduce((a,b)=>a+b,0)!==total)throw Error('Desglose incoherente');
  return {state:total?'won':'lost',prize:total/100,draw:d,components:[...map].map(([label,cents])=>({label,amount:cents/100})),message:'Importe bruto estimado según histórico SELAE. No verifica la autenticidad ni el derecho de cobro.'};
 }catch(e){return pending(e.message||'Datos del sorteo incompletos.');}
}

const {LotoScanReceipt,LotoScanEuromillonesCheck,LotoScanBonolotoReceipt,LotoScanBonolotoCheck}=globalThis;
const pending=message=>({state:'pending',message,components:[]});
function validatePrimitiva(r){
 const errors=[],multiple=r.modality==='multiple',rows=r.selections,counts={5:44,7:7,8:28,9:84,10:210,11:462};
 const count=Array.isArray(rows)?multiple?counts[rows[0]?.main?.length]:rows.length:null;
 const valid=s=>Array.isArray(s?.main)&&Array.isArray(s.extra)&&!s.extra.length&&s.main.length===(multiple?rows[0].main.length:6)&&new Set(s.main).size===s.main.length&&s.main.every(n=>Number.isInteger(n)&&n>=1&&n<=49);
 if(!['simple','several','multiple'].includes(r.modality)||!Array.isArray(rows)||!rows.length||rows.length>8||multiple&&rows.length!==1||r.modality==='simple'&&rows.length!==1||r.modality==='several'&&rows.length<2||!count||r.combinationCount!==count||!rows.every(valid))errors.push('Apuestas de Primitiva incompletas.');
 if(!Number.isInteger(r.complements?.reintegro)||r.complements.reintegro<0||r.complements.reintegro>9)errors.push('Reintegro inválido.');
 if(r.complements?.joker!==null&&!/^[0-9]{7}$/.test(r.complements?.joker??''))errors.push('Joker inválido.');
 if(r.amountCents!==null&&(!Number.isSafeInteger(r.amountCents)||r.amountCents<0))errors.push('Importe inválido.');
 if(!primitivaPassDates(r))errors.push('Calendario no verificable.');
 return {ready:!errors.length,errors,combinationCount:count};
}
const validators={euromillones:LotoScanReceipt.validateReceipt,bonoloto:LotoScanBonolotoReceipt.validateBonoloto,primitiva:validatePrimitiva,gordo:validateGordo,eurodreams:validateDreams,quiniela:validateQuiniela,quinigol:validateQuinigol,lototurf:validateLototurf,quintuple:validateQuintuple,loteria_nacional:validateNational};
const codes={euromillones:'EMIL',bonoloto:'BONO',primitiva:'LAPR',gordo:'ELGR',eurodreams:'EDMS',quiniela:'LAQU',quinigol:'QGOL',lototurf:'LOTU',quintuple:'QUPL'};
// A sports jornada is identified by game, season and number, not by the
// weekend's start/end date. The saved date remains an immutable date anchor.
const sportsCode=game=>({quiniela:'LAQU',quinigol:'QGOL'})[game];
const validSeason=s=>typeof s==='string'&&/^\d{4}-\d{4}$/.test(s)&&Number(s.slice(5))===Number(s.slice(0,4))+1;
const validRound=n=>/^\d{1,3}$/.test(String(n??''))&&Number(n)>0;
const roundKey=(s,n)=>s+':'+Number(n);
const iso=d=>!!LotoScanRules.dateOf(d);
function sportsOfficial(game){
 const code=sportsCode(game);if(!code)return [];
 return Object.entries(OFFICIAL_DRAWS_UI[code]).flatMap(([date,x])=>{
  const d=x.draw;
  return iso(date)&&validSeason(d.temporada)&&validRound(d.jornada)?[{season:d.temporada,jornada:String(Number(d.jornada)),date,start:date,end:date,id:String(d.id_sorteo),status:'published'}]:[];
 });
}
function sportsJornadas(game,calendar){
 const code=sportsCode(game);if(!code)return [];
 const official=sportsOfficial(game),group=new Map(),add=x=>{const key=roundKey(x.season,x.jornada);if(!group.has(key))group.set(key,[]);group.get(key).push(x);};
 official.forEach(add);
 const rows=(Array.isArray(calendar?.jornadas)?calendar.jornadas:[]).filter(x=>x?.game_id===code&&validRound(x.jornada)&&iso(x.inicio)&&iso(x.fin)&&x.inicio<=x.fin);
 const anchors=rows.filter(x=>validSeason(x.temporada)&&x.fuente_confirmacion==='fechav3'&&['fecha_confirmada','horarios_confirmados'].includes(x.estado)&&iso(x.fecha_sorteo)&&/^\d{10}$/.test(String(x.id_sorteo)));
 for(const row of rows){
  const n=String(Number(row.jornada));
  const matching=official.filter(x=>x.jornada===n&&(row.temporada?x.season===row.temporada:x.date>=row.inicio&&x.date<=row.fin));
  if(matching.length===1){const x=matching[0];if(x.date>=row.inicio&&x.date<=row.fin){x.start=row.inicio;x.end=row.fin;}continue;}
  if(matching.length>1)continue;
  const confirmed=anchors.includes(row);
  if(!confirmed&&row.estado!=='por_confirmar')continue;
  let season=validSeason(row.temporada)?row.temporada:null;
  // The advance PDF can omit season. Only associate a nearby, consecutive
  // round with a confirmed season when every eligible anchor agrees.
  if(!season){
   const possibilities=new Set(anchors.filter(a=>Math.abs(Number(a.jornada)-Number(n))<=2&&Math.abs(Date.parse(a.inicio)-Date.parse(row.inicio))<=14*86400000&&Math.sign(Number(n)-Number(a.jornada))===Math.sign(Date.parse(row.inicio)-Date.parse(a.inicio))&&row.inicio.slice(0,7)===a.inicio.slice(0,7)&&!['06','07','08'].includes(row.inicio.slice(5,7))).map(a=>a.temporada));
   if(possibilities.size===1)season=[...possibilities][0];
  }
  if(!season)continue;
  const key=roundKey(season,n);if(group.get(key)?.some(x=>x.status==='published'))continue;
  add({season,jornada:n,date:confirmed?row.fecha_sorteo:row.inicio,start:row.inicio,end:row.fin,id:confirmed?String(row.id_sorteo):null,status:confirmed?'confirmed':'provisional'});
 }
 return [...group.values()].filter(a=>a.length===1).map(a=>a[0]).sort((a,b)=>b.start.localeCompare(a.start)||Number(b.jornada)-Number(a.jornada));
}
function nextSportsJornada(game,calendar,today){
 if(!iso(today))return null;
 return sportsJornadas(game,calendar).filter(r=>r.status!=='published'&&r.end>=today)
  .sort((a,b)=>a.start.localeCompare(b.start)||Number(a.jornada)-Number(b.jornada))[0]||null;
}
function sportsMatchTeams(game,calendar,season,jornada,date){
 const code=sportsCode(game);if(!code)return [];
 const catalog=sportsJornadas(game,calendar);
 const selected=catalog.filter(r=>season&&jornada?r.season===season&&r.jornada===String(Number(jornada)):r.date===date);
 if(selected.length!==1)return [];
 const r=selected[0];
 const valid=matches=>{
  const count=code==='LAQU'?15:6;
  if(!Array.isArray(matches)||matches.length!==count)return [];
  const pairs=matches.map(m=>[m?.local,m?.visitante]);
  if(pairs.some(p=>p.some(n=>typeof n!=='string'||!n.trim()||n.length>120)||p[0]===p[1])||new Set(pairs.map(p=>JSON.stringify(p))).size!==count)return [];
  return pairs;
 };
 if(r.status==='published'){
  const item=OFFICIAL_DRAWS_UI[code]?.[r.date];
  if(item?.source?.provider==='SELAE'&&String(item.draw?.id_sorteo)===r.id)return valid(item.result?.matches);
  return [];
 }
 const matches=(calendar?.jornadas||[]).filter(x=>x.game_id===code&&x.temporada===r.season&&String(Number(x.jornada))===r.jornada&&x.fuente_confirmacion==='fechav3'&&/^\d{10}$/.test(String(x.id_sorteo))&&x.fecha_sorteo===r.date);
 return matches.length===1?valid(matches[0].equipos):[];
}
function resolveSports(r){
 if(!sportsCode(r.game)||!validSeason(r.season)||!validRound(r.jornada))return {receipt:r};
 const matches=sportsOfficial(r.game).filter(x=>x.season===r.season&&x.jornada===String(Number(r.jornada)));
 if(matches.length!==1)return {receipt:null,message:matches.length?'Identidad de jornada ambigua; revisa el boleto.':'Escrutinio de la jornada pendiente.'};
 const match=matches[0];
 // An older record may have contradictory date and identity. Do not silently
 // override a different official draw unless the user chose the jornada.
 const chosen=r.evidence?.jornada?.source==='manual'&&r.evidence?.jornada?.state==='confirmed';
 if(!chosen&&match.date!==r.drawDate&&OFFICIAL_DRAWS_UI[sportsCode(r.game)][r.drawDate])return {receipt:null,message:'La fecha y la jornada guardadas no coinciden. Revisa el boleto.'};
 if(r.drawCode!=null&&(!/^\d{1,3}$/.test(String(r.drawCode))||Number(r.drawCode)!==Number(match.id.slice(-3))))return {receipt:null,message:'Identificador de sorteo incompatible.'};
 return {receipt:{...r,drawDate:match.date}};
}
function validate(r){
 try{
  if(!r||!Object.hasOwn(validators,r.game))return {ready:false,errors:['Juego no admitido']};
  return validators[r.game](r);
 }catch{return {ready:false,errors:['Resguardo incompatible']};}
}
function check(r){
 try{
  const v=validate(r);
  if(!v.ready){const result=pending('Resguardo incompleto o no validado: '+[...(v.errors||[]),...(v.missing||[])].join('; '));return r?.game==='quintuple'?{...result,state:'review'}:result;}
  if(sportsCode(r.game)){
   const resolved=resolveSports(r);if(!resolved.receipt)return pending(resolved.message);
   r=resolved.receipt;
  }
  if(r.game==='loteria_nacional')return settleNational(r,national[r.drawDate]);
  const code=codes[r.game],history=OFFICIAL_DRAWS_UI[code],draw=history?.[r.drawDate];
  if(draw&&r.drawCode!=null&&(!/^\d{1,3}$/.test(String(r.drawCode))||Number(r.drawCode)!==Number(String(draw.draw.id_sorteo??'').slice(-3))))return {...pending('Identificador de sorteo incompatible.'),...(r.game==='quintuple'?{state:'review'}:{})};
  if(strictHorseEvidence&&['LOTU','QUPL'].includes(code)&&!horseEvidenceReady(code,r.drawDate,draw,HIPICA_DOCUMENTS[r.drawDate]))return pending('Documentación hípica final pendiente de verificar.');
  switch(r.game){
   case 'euromillones':return LotoScanEuromillonesCheck.check(r,officialUiCheck,draw);
   case 'bonoloto':return LotoScanBonolotoCheck.check(r,officialUiCheck);
   case 'primitiva':return settlePrimitivaPass(r,history,officialUiCheck);
   case 'gordo':return settleGordo(r,history);
   case 'eurodreams':return settleDreams(r,history);
   case 'quiniela':return settleQuiniela(r,history);
   case 'quinigol':return settleQuinigol(r,history);
   case 'lototurf':return settleLototurf(r,history);
   case 'quintuple':return settleQuintuple(r,history);
   default:return pending('Juego no admitido.');
  }
 }catch{return pending('No se pudo completar la comprobación de forma segura.');}
}
function dates(r){
 if(!validate(r).ready)return null;
 if(r.game==='primitiva')return primitivaPassDates(r);
 if(r.game==='gordo')return gordoDates(r);
 if(r.game==='eurodreams')return euroDreamsDates(r);
 return [r.drawDate];
}

function price(r){
 const unknown={cents:null,source:'unknown',rateId:null};
 try{
  const v=validate(r);if(!v.ready)return unknown;
  if(r.amountCents!=null)return {cents:r.amountCents,source:'manual',rateId:null};
  if(r.game==='loteria_nacional'){
   const d=national[r.drawDate];
   if(nationalIdentity(r,d)){
    NationalEngine.register(d);
    const cents=Math.round(d.precioDecimo*100)*r.fractionCount;
    if(Number.isSafeInteger(cents)&&cents>0)return {cents,source:'tariff',rateId:'LNAC-'+d.drawIdSorteo};
   }
   if(!d&&r.printed&&['2025-12-22','2026-12-22'].includes(r.drawDate)&&Number(r.drawCode)===102&&r.estimatedUnitCents===2000)return {cents:2000*r.fractionCount,source:'tariff',rateId:'LNAC-navidad-'+r.drawDate};
   return unknown;
  }
  const rule=LotoScanRules.at(r.game,r.drawDate);if(!rule)return unknown;
  if(['quiniela','quinigol','quintuple'].includes(r.game)){
   const p={quiniela:quinielaPrice,quinigol:quinigolPrice,quintuple:quintuplePrice}[r.game](r);
   return p&&Number.isSafeInteger(p.cents)&&p.cents>0?{...p,rateId:rule.id}:unknown;
  }
  return LotoScanRules.passPrice(r.game,dates(r),v.combinationCount??r.combinationCount??v.count,r.game==='primitiva'&&r.complements.joker!==null)||unknown;
 }catch{return unknown;}
}

if(strictHorseEvidence)for(const date of Object.keys(HIPICA_DOCUMENTS))delete HIPICA_DOCUMENTS[date];
if(hipica)mergeHipicaArchive(hipica,OFFICIAL_DRAWS_UI);
return Object.freeze({validate,check,dates,price,sportsJornadas,nextSportsJornada,sportsMatchTeams,horseEvidenceReady});
}
if(typeof module==='object'&&module.exports)module.exports={createPrizeEngine};
else globalThis.LotoScanPrizeEngine=Object.freeze({createPrizeEngine});
