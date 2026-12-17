// A user-entered test record, not proof of purchase. One isolated identity.
// Exact schema and shared engine validation at the registration boundary.
const manualId='pilot-manual-bonoloto-v1';
function manualRecord(drawDate,bets,reintegro){
 if(typeof drawDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(drawDate))throw Error('Fecha inválida');
 const day=new Date(drawDate+'T00:00:00Z');
 if(!Number.isFinite(+day)||day.toISOString().slice(0,10)!==drawDate)throw Error('Fecha inválida');
 if(!Array.isArray(bets)||bets.length!==2||!bets.every(b=>Array.isArray(b)&&b.length===6&&b.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=49)&&new Set(b).size===6))throw Error('Introduce dos apuestas de seis números distintos entre 1 y 49');
 if(!Number.isSafeInteger(reintegro)||reintegro<0||reintegro>9)throw Error('Reintegro inválido');
 const evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
 return {kind:'receipt',schemaVersion:1,receipt:{game:'bonoloto',drawDate,drawCode:null,drawCount:1,subscription:0,modality:'several',selections:bets.map(b=>({main:[...b].sort((a,b)=>a-b),extra:[]})),amountCents:null,complements:{reintegro},evidence},drawDates:[drawDate]};
}
function madridDay(now=Date.now()){
 const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now));
 return ['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('-');
}
function dateBounds(now=Date.now()){
 const min=madridDay(now),max=new Date(Date.parse(min+'T00:00:00Z')+7*86400000).toISOString().slice(0,10);return {min,max};
}
function allowedDate(day,now=Date.now()){
 const {min,max}=dateBounds(now);return typeof day==='string'&&day>=min&&day<=max;
}
const manualPilotEnabled=e=>e?.PERSONAL_MANUAL_DRAW_DATE==='2026-12-18'&&e.PERSONAL_MANUAL_PILOT_ENABLED==='1'&&e.PERSONAL_TICKET_API_ENABLED==='1'&&e.PERSONAL_REAL_PILOT_DELIVERY_ENABLED==='1'&&e.PERSONAL_DEMO_TICKET_ENABLED==='0'&&e.PERSONAL_DEMO_DELIVERY_ENABLED==='0'&&e.PERSONAL_TEST_PUSH_ENABLED==='0'&&e.PERSONAL_DELIVERY_ENABLED==='1'&&e.PERSONAL_PILOT_ENABLED==='1'&&e.LOTOSCAN_ENV==='notifications-staging-v1';
export {manualId,manualRecord,madridDay,dateBounds,allowedDate,manualPilotEnabled};
