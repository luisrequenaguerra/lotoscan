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
async function main(){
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
 // Saturday fixture uses the confirmed printed layout; number and security digits are synthetic.
 const saturday=code('5','100','6','09','001','01234');
 const sat=context.parseNationalBarcode(saturday),sr=JSON.parse(JSON.stringify(sat.receipt));
 assert.equal(sat.status,'review',path);assert.equal(sr.drawDate,'2026-12-12');assert.equal(sr.drawCode,'100');
 assert.equal(sr.number,'01234');assert.equal(sr.series,1);assert.deepEqual(sr.fractions,[9]);assert.equal(sr.amountCents,600);assert.equal(sr.estimatedUnitCents,600);
 assert(!JSON.stringify(sr).includes(saturday));
 assert.equal(context.parseNationalBarcode(saturday,null).status,'review');
 assert.equal(context.parseNationalBarcode(saturday,{draws:{}}).status,'unsupported');
 const satRow=Object.values(calendar.draws).find(x=>x.date==='2026-12-12');
 assert(satRow&&satRow.model===102&&satRow.price===6);
 for(const wrong of [{...satRow,model:88},{...satRow,price:20},{...satRow,date:'2026-12-11'},{...satRow,status:'cancelado'}])assert.equal(context.parseNationalBarcode(saturday,{draws:{a:wrong}}).status,'unsupported');
 assert.equal(context.parseNationalBarcode(saturday,{draws:{a:satRow,b:{...satRow,id:'9999999100'}}}).status,'unsupported');
 for(const bad of [code('6','100','6','09','001','01234'),code('5','101','6','09','001','01234'),code('5','100','6','00','001','01234'),code('5','100','6','11','001','01234'),code('5','100','6','09','000','01234')])assert.equal(context.parseNationalBarcode(bad).status,'unsupported');
 const thurs=context.parseNationalBarcode(code('6','099','6','01','001','01234'));
 assert.equal(thurs.status,'review');assert.equal(thurs.receipt.drawDate,'2026-12-10');
 const satPast=Object.entries(national).find(([date,d])=>d.modelDraw===102&&d.precioDecimo===6);
 assert(satPast);
 const [sdate,sd]=satPast;
 const sp={...sr,drawDate:sdate,drawCode:String(sd.drawIdSorteo).slice(-3),printedDrawId:String(sd.drawIdSorteo),printedModel:sd.modelDraw,printedYearDigit:sdate[3],number:sd.primerPremio.decimo};
 const sNormal=engine.check({...sp,printed:false}),sPrinted=engine.check(sp);
 assert.equal(sNormal.state,'won');assert.equal(sPrinted.state,'won');assert.equal(sPrinted.prize,sNormal.prize);
 assert.equal(engine.price(sr).cents,600);
 assert.equal(engine.check({...sp,estimatedUnitCents:300}).state,'pending');
 assert.equal(engine.check({...sp,estimatedUnitCents:2000}).state,'pending');
 assert.equal(engine.check({...sp,drawCode:'999'}).state,'pending');
 const christ=context.parseNationalBarcode(code('5','102','6','02','001','01234'));
 assert.equal(christ.status,'review');assert.equal(christ.receipt.drawDate,'2026-12-22');assert.equal(christ.receipt.estimatedUnitCents,2000);
 // A previously future fixture may have been published since this test was written.
 // Test the pending case against a snapshot without that draw, and the actual
 // published case independently. Never depend on yesterday still being future.
 const unpublished={...national};delete unpublished[r.drawDate];
 assert.equal(createPrizeEngine({national:unpublished}).check(r).state,'pending','unpublished draw must not be checked');
 if(national[r.drawDate]){
  const winning={...r,number:national[r.drawDate].primerPremio.decimo};
  const verified=engine.check(winning),normal=engine.check({...winning,printed:false});
  assert.equal(verified.state,'won');assert.equal(verified.prize,normal.prize);
 }
 const past=Object.entries(national).find(([date,d])=>d.modelDraw===88&&date.startsWith('2026'));
 assert(past);
 const [date,d]=past;
 const previous={...r,drawDate:date,drawCode:String(d.drawIdSorteo).slice(-3),printedDrawId:String(d.drawIdSorteo),printedModel:d.modelDraw,number:d.primerPremio.decimo};
 const normal=engine.check({...previous,printed:false});
 const printed=engine.check(previous);
 assert.equal(normal.state,'won');assert.equal(printed.state,'won');assert.equal(printed.prize,normal.prize);
 assert.equal(engine.check({...previous,drawCode:'999'}).state,'pending');
 assert.equal(engine.check({...previous,estimatedUnitCents:2000}).state,'pending');
 assert.equal(engine.price(r).cents,300);
 const christmas=Object.entries(national).find(([date,d])=>d.modelDraw===108);
 if(christmas){
  const [day,draw]=christmas;
  const receipt={...r,drawDate:day,drawCode:String(draw.drawIdSorteo).slice(-3),printedDrawId:String(draw.drawIdSorteo),printedModel:draw.modelDraw,printedYearDigit:day[3],number:draw.primerPremio.decimo,amountCents:null,estimatedUnitCents:2000};
  assert.equal(engine.check(receipt).state,'won');
  assert.equal(engine.check({...receipt,estimatedUnitCents:300}).state,'pending');
 }
 // Test every archived official edition, with synthetic digits and no private barcode.
 const archive={draws:{}};
 for(const [date,d] of Object.entries(national)){
  const id=String(d.drawIdSorteo),model=d.modelDraw;
  archive.draws[id]={id,date,model,price:d.precioDecimo,name:String(d.nombreDelSorteo||'').replace(/\s+/g,' ').trim(),status:'publicado',kind:model===88||model===102?'ordinario':model===108?'navidad':'extraordinario'};
 }
 const verifiedModels=new Set();
 for(const x of Object.values(archive.draws)){
  const raw=code(x.model===88?'6':'5',x.id.slice(-3),x.date[3],'01','001','01234');
  const q=context.parseNationalBarcode(raw,archive);
  assert.equal(q.status,'review',path+' '+x.date+' '+x.name);
  const rec=JSON.parse(JSON.stringify(q.receipt)),d=national[x.date];
  assert.equal(rec.drawDate,x.date);assert.equal(rec.printedDrawId,x.id);assert.equal(rec.printedModel,x.model);
  assert.equal(rec.estimatedUnitCents,Math.round(x.price*100));
  const winner={...rec,number:d.primerPremio.decimo};
  assert.equal(engine.check(winner).state,'won',x.date);
  assert.equal(engine.check(winner).prize,engine.check({...winner,printed:false}).prize);
  assert.equal(engine.check({...winner,printedModel:999}).state,'pending');
  assert.equal(engine.check({...winner,printedDrawId:'9999999'+rec.drawCode}).state,'pending');
  assert.equal(engine.check({...winner,estimatedUnitCents:rec.estimatedUnitCents+100}).state,'pending');
  assert(!JSON.stringify(rec).includes(raw));verifiedModels.add(x.model);
 }
 assert.deepEqual([...verifiedModels].sort((a,b)=>a-b),[82,88,101,102,105,108,112,113]);
 const nino=code('5','001','7','10','055','00001');
 const q=context.parseNationalBarcode(nino);
 assert.equal(q.status,'review');assert.equal(q.receipt.printedModel,114);assert.equal(q.receipt.drawDate,'2027-01-06');assert.equal(q.receipt.estimatedUnitCents,2000);
 assert.equal(context.printedNationalTitle(q.receipt),'Lotería de El Niño.');
 assert.equal(engine.check(q.receipt).state,'pending');
 const f={id:'1999999003',date:'2027-01-23',model:999,kind:'desconocido',price:17,name:'SORTEO EXTRAORDINARIO DE PRUEBA',status:'programado'};
 for(const prefix of ['5','6']){
  const future=context.parseNationalBarcode(code(prefix,'003','7','10','001','00001'),{draws:{a:f}});
  assert.equal(future.status,'review');assert.equal(future.receipt.printedModel,999);assert.equal(future.receipt.amountCents,1700);assert.equal(engine.check(future.receipt).state,'pending');
 }
 assert.equal(context.parseNationalBarcode(code('5','003','7','10','001','00001'),{draws:{a:f,b:{...f,id:'1999998003'}}}).status,'unsupported');
 const pastExtra=Object.values(archive.draws).find(x=>x.model===105);
 const histCode=code('5',pastExtra.id.slice(-3),pastExtra.date[3],'01','001','01234');
 const calls=[];
 context.pickerData={national:calendar,manifest:rows};
 context.loadPickerSources=async()=>{};
 context.loadNational=async date=>{calls.push(date);return national[date]||null;};
 assert.equal(context.parseNationalBarcode(histCode).status,'unsupported');
 await context.enrichPrintedCalendar(histCode);
 assert.equal(context.parseNationalBarcode(histCode).receipt.printedModel,105);
 assert(calls.length>0&&calls.length<15,'bounded history requests');
 context.pickerData={national:calendar,manifest:rows};
 context.loadNational=async()=>null;
 await context.enrichPrintedCalendar(histCode);
 assert.equal(context.parseNationalBarcode(histCode).status,'unsupported','incomplete historical lookup stays unresolved');
 context.pickerData={national:calendar,manifest:rows};
 const fallbackStart=html.indexOf('const LNAC_C128_PATTERNS='),fallbackEnd=html.indexOf('async function decodeNationalImage(',fallbackStart);
 assert(fallbackStart>=0&&fallbackEnd>fallbackStart);
 const decoder=vm.createContext({});
 vm.runInContext(html.slice(fallbackStart,fallbackEnd)+'\nthis.patterns=LNAC_C128_PATTERNS;',decoder);
 function raster(raw,{badChecksum=false,oneLine=false,noise=false}={}){
  const values=raw.match(/../g).map(Number),check=(105+values.reduce((sum,v,i)=>sum+(i+1)*v,0)+(badChecksum?1:0))%103;
  const row=Array(32).fill(230);let black=true,i=0;
  for(const value of [105,...values,check,106])for(const modules of decoder.patterns[value]){
   const width=modules*4+(noise?(i++%3)-1:0);
   for(let j=0;j<width;j++)row.push(black?35+(noise?j%17:0):220+(noise?j%15:0));
   black=!black;
  }
  row.push(...Array(32).fill(230));
  const w=row.length,h=60,rgba=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const k=(y*w+x)*4,v=y>=12&&y<48&&(!oneLine||y===24)?row[x]:230;
   rgba[k]=rgba[k+1]=rgba[k+2]=v;rgba[k+3]=255;
  }
  return {width:w,height:h,data:rgba};
 }
 for(const raw of [fixture,saturday,nino,histCode,code('5','102','6','03','001','01234')]){
  assert.equal(decoder.readCode128(null,raster(raw)),raw,'fallback without external library');
  assert.equal(decoder.readCode128(null,raster(raw,{noise:true})),raw,'variable bar widths');
  assert.equal(decoder.readCode128(null,raster(raw,{badChecksum:true})),null,'bad checksum');
  assert.equal(decoder.readCode128(null,raster(raw,{oneLine:true})),null,'single row insufficient');
 }
 assert.equal(decoder.readCode128(null,raster(code('4','100','6','09','001','01234'))),null,'other prefix');
 assert(html.includes('if(!parsed)parsed=await decodeNationalImage'));
 // Public copy is not part of barcode support; verify the real capture pipeline instead.
 assert(html.includes('function parseNationalBarcode('));
 assert(html.includes('readCode128(z,image)'));
 assert(html.includes("nationalCalendarRequested=true"));assert(html.includes("printedNationalTitle(r)"));
 console.log('OK '+path+': Thursday and Saturday recognition, official calendar, leading zeros, invalid codes, Christmas, prize model guard and future draw');
}

}
main().catch(e=>{console.error(e);process.exitCode=1;});
