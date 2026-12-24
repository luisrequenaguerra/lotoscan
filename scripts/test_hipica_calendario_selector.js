const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const hipica=JSON.parse(fs.readFileSync('datos/lotoscan/hipica/calendario.json'));
const games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json')).games;
const dateOf=s=>{if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;const d=new Date(s+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s?d:null;};
for(const file of ['index.html','integracion-app/index.html','preview-reconocimiento/index.html']){
 const html=fs.readFileSync(file,'utf8'),start=html.indexOf('const variablePickerCodes='),end=html.indexOf('function pickerGame(',start);
 assert(start>=0&&end>start);
 const context={LotoScanRules:{dateOf},window:{},Date,Intl};
 vm.createContext(context);vm.runInContext(html.slice(start,end),context);
 const status=(game,date,data={hipica},today='2026-12-21',history=games)=>context.pickerDateStatus(game,date,history,data,today);
 for(const game of ['lototurf','quintuple']){
  for(const r of hipica.jornadas)assert.equal(status(game,r.fecha),'provisional',game+' '+r.fecha);
  assert.equal(status(game,'2027-01-04'),'unknown');
  assert.equal(status(game,'2027-01-03',{},'2026-12-21'),'unknown');
  assert.equal(status(game,'2027-01-03',{hipica},'2027-01-04'),'unknown');
  assert.equal(status(game,'2026-12-20'),'confirmed');
  assert.equal(status(game,'2026-12-27'),'provisional');
  assert.equal(status(game,'2026-12-27',{hipica},'2026-12-28',{}),'unknown');
  const code=game==='lototurf'?'LOTU':'QUPL';
  const variable={jornadas:[{game_id:code,estado:'fecha_confirmada',fecha_sorteo:'2027-01-03',fuente_confirmacion:'fechav3'}]};
  assert.equal(status(game,'2027-01-03',{hipica,variable}),'confirmed');
  const confirmed27={variable:{jornadas:[{game_id:code,estado:'fecha_confirmada',fecha_sorteo:'2026-12-27',fuente_confirmacion:'fechav3'}]},hipica};
  assert.equal(status(game,'2026-12-27',confirmed27),'confirmed');
  const official27={[code]:{'2026-12-27':{source:{provider:'SELAE'},draw:{date:'2026-12-27',game_id:code}}}};
  assert.equal(status(game,'2026-12-27',{hipica},'2026-12-28',official27),'confirmed');
  const future={hipica:{version:1,jornadas:[{fecha:'2028-02-29',estado:'programada_anual'}]}};
  assert.equal(status(game,'2028-02-29',future),'provisional');
 }
 assert.equal(status('quiniela','2027-01-03'),'unknown');
 console.log('OK '+file+': 80 shared future dates, official priority, past/missing data and future years');
}
