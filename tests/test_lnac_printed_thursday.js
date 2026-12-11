'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {createPrizeEngine}=require('../integration/prize-engine.js');
const calendar=JSON.parse(fs.readFileSync('datos/lotoscan/lnac/calendario.json'));
const rows=JSON.parse(fs.readFileSync('resultados/lnac/manifest.json')).draws;
const national=Object.fromEntries(rows.map(x=>[x.date,JSON.parse(fs.readFileSync(x.file))]));
const engine=createPrizeEngine({national});
const code=(prefix,draw,year,fraction,series,number)=>prefix+draw+year+fraction+series+'0'+number+'0000';
// Synthetic number and security suffix, never a customer's real barcode.
const fixture=code('6','101','6','02','001','01234');
for(const path of ['index.html','integracion-app/index.html','preview-reconocimiento/index.html']){
 const html=fs.readFileSync(path,'utf8');
 const start=html.indexOf('function validateNational(r)'),end=html.indexOf('function parseNationalQR(',start);
 assert(start>=0&&end>start,path);
 const context=vm.createContext({LotoScanRules:{dateOf:v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)},pickerData:{national:calendar}});
 vm.runInContext(html.slice(start,end),context);
 const parsed=context.parseNationalBarcode(fixture),r=JSON.parse(JSON.stringify(parsed.receipt));
 assert.equal(parsed.status,'review',path);
 assert.equal(r.game,'loteria_nacional');assert.equal(r.drawDate,'2026-12-17');assert.equal(r.drawCode,'101');
 assert.equal(r.number,'01234');assert.equal(r.series,1);assert.deepEqual(r.fractions,[2]);
 assert.equal(r.amountCents,300);assert.equal(r.estimatedUnitCents,300);
 assert.equal(r.evidence.number.state,'review');assert.equal(r.evidence.drawDate.source,'calendar_proposal');
 assert(!JSON.stringify(r).includes(fixture));
 assert.equal(context.parseNationalBarcode(fixture,null).status,'review');
 assert.equal(context.parseNationalBarcode(fixture,{draws:{}}).status,'unsupported');
 for(const bad of [code('6','100','6','02','001','01234'),code('6','102','6','02','001','01234'),code('6','101','5','02','001','01234'),code('6','101','6','00','001','01234'),code('6','101','6','11','001','01234'),code('6','101','6','02','000','01234'),code('5','101','6','02','001','01234')])assert.equal(context.parseNationalBarcode(bad).status,'unsupported',bad);
 const christ=context.parseNationalBarcode(code('5','102','6','02','001','01234'));
 assert.equal(christ.status,'review');assert.equal(christ.receipt.drawDate,'2026-12-22');assert.equal(christ.receipt.estimatedUnitCents,2000);
 assert.equal(engine.check(r).state,'pending','future draw must not be checked');
 const past=Object.entries(national).find(([date,d])=>d.modelDraw===88&&date.startsWith('2026'));
 assert(past);
 const [date,d]=past;
 const previous={...r,drawDate:date,drawCode:String(d.drawIdSorteo).slice(-3),number:d.primerPremio.decimo};
 const normal=engine.check({...previous,printed:false});
 const printed=engine.check(previous);
 assert.equal(normal.state,'won');assert.equal(printed.state,'won');assert.equal(printed.prize,normal.prize);
 assert.equal(engine.check({...previous,drawCode:'999'}).state,'pending');
 assert.equal(engine.check({...previous,estimatedUnitCents:2000}).state,'pending');
 assert.equal(engine.price(r).cents,300);
 const christmas=Object.entries(national).find(([date,d])=>d.modelDraw===108);
 if(christmas){
  const [day,draw]=christmas;
  const receipt={...r,drawDate:day,drawCode:String(draw.drawIdSorteo).slice(-3),printedYearDigit:day[3],number:draw.primerPremio.decimo,amountCents:null,estimatedUnitCents:2000};
  assert.equal(engine.check(receipt).state,'won');
  assert.equal(engine.check({...receipt,estimatedUnitCents:300}).state,'pending');
 }
 assert(html.includes("nationalCalendarRequested=true"));assert(html.includes("r.printed&&r.estimatedUnitCents===2000?'Lotería de Navidad.'"));
 console.log('OK '+path+': Thursday recognition, official calendar, leading zeros, invalid codes, Christmas, prize model guard and future draw');
}
