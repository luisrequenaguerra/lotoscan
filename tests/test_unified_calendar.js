'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const history=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8')).games;
const data={variable:JSON.parse(fs.readFileSync('datos/lotoscan/calendario_variable.json','utf8')),national:JSON.parse(fs.readFileSync('datos/lotoscan/lnac/calendario.json','utf8')),manifest:JSON.parse(fs.readFileSync('resultados/lnac/manifest.json','utf8')).draws};
for(const path of ['integracion-app/index.html','preview-reconocimiento/index.html']){
 const html=fs.readFileSync(path,'utf8');
 const block=html.slice(html.indexOf('const variablePickerCodes='),html.indexOf('function pickerGame('));
 const rules=html.slice(html.indexOf('const LotoScanRules='),html.indexOf('/* Modelo provisional aislado:'));
 const day=html.slice(html.indexOf('function drawDayAllowed('),html.indexOf('const calendarMonthFormat='));
 const classify=new Function(rules+day+block+'return pickerDateStatus;')();
 const status=(g,d,h=history,x=data)=>classify(g,d,h,x);
 assert.equal(status('bonoloto','2026-12-07'),'regular');
 assert.equal(status('euromillones','2026-12-08'),'regular');
 assert.equal(status('euromillones','2026-12-09'),'blocked');
 assert.equal(status('primitiva','2026-12-07'),'regular');
 assert.equal(status('eurodreams','2026-12-10'),'regular');
 assert.equal(status('gordo','2026-12-13'),'regular');
 assert.equal(status('loteria_nacional','2026-12-22'),'confirmed');
 assert.equal(status('loteria_nacional','2027-01-06'),'confirmed');
 assert.equal(status('loteria_nacional','2026-12-26'),'unknown');
 assert.equal(status('lototurf','2026-12-06'),'confirmed');
 assert.equal(status('quintuple','2026-12-06'),'confirmed');
 assert.equal(status('quiniela','2026-12-09'),'confirmed');
 assert.equal(status('quinigol','2026-12-09'),'confirmed');
 assert.equal(status('quiniela','2026-12-12',{},data),'provisional');
 assert.equal(status('quiniela','2026-12-13',{},data),'unknown');
 assert.equal(status('lototurf','2026-12-09',{},{}),'unknown');
 assert.equal(status('loteria_nacional','2026-12-10',{},{}),'unknown');
 assert.equal(status('loteria_nacional','2026-02-30'),'blocked');
 for(const id of ['date','qDate','gDate','pDate','nDate']){assert.ok(html.includes('id="'+id+'" type="hidden"'));assert.ok(html.includes('id="'+id+'Trigger"'));}
 console.log('OK '+path+': common date picker, fixed schedules, confirmed/provisional/unknown dates and national specials');
}
