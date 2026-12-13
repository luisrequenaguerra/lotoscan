'use strict';
const {createRouting}=require('./routing.js');
function routingTests(createRouting){
 const r=createRouting({validate:x=>({ready:x?.valid!==false}),dates:x=>x.dates||[x.drawDate]});
 const d='2026-12-12',e='2026-12-14';
 const rec=(game,extra={})=>({kind:'receipt',schemaVersion:1,drawDates:null,receipt:{game,drawDate:d,...extra}});
 const event=(code,extra={})=>({code,date:d,drawId:'1331409100',...extra});
 const tests=[
 [r.ticketKeys(rec('bonoloto')),['BONO:date:'+d]],
 [r.ticketKeys(rec('primitiva',{dates:[d,e]})),['LAPR:date:'+d,'LAPR:date:'+e]],
 [r.ticketKeys(rec('quiniela',{jornada:'007',season:'2026-2027'})),['LAQU:round:2026-2027:7']],
 [r.ticketKeys(rec('quinigol')),['QGOL:date:'+d]],
 [r.ticketKeys(rec('loteria_nacional')),['LNAC:date:'+d]],
 [r.ticketKeys(rec('quiniela',{jornada:'7'})),[]],
 [r.ticketKeys(rec('quiniela',{jornada:'7',season:'2026-2028'})),[]],
 [r.ticketKeys(rec('bonoloto',{drawDate:'2026-02-30'})),[]],
 [r.ticketKeys(rec('bonoloto',{dates:[d,d]})),[]],
 [r.ticketKeys(rec('bonoloto',{valid:false})),[]],
 [r.ticketKeys({...rec('bonoloto'),drawDates:[e]}),[]],
 [r.ticketKeys({...rec('bonoloto'),kind:'legacy'}),[]],
 [r.ticketKeys(rec('__proto__')),[]],
 [r.publicationKeys(event('BONO')),['BONO:date:'+d]],
 [r.publicationKeys(event('LAQU',{round:'7',season:'2026-2027'})),['LAQU:date:'+d,'LAQU:round:2026-2027:7']],
 [r.publicationKeys(event('LAQU')),[]],
 [r.publicationKeys(event('BONO',{drawId:'invalid'})),[]],
 [r.publicationKeys(event('unknown')),[]],
 [r.publicationKeys(event('QGOL',{round:'0',season:'2026-2027'})),[]],
 [r.publicationKeys(event('LNAC')),['LNAC:date:'+d]]
 ];
 for(const [actual,expected] of tests)if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error(JSON.stringify({actual,expected}));
 return tests.length;
}
console.log('Routing tests passed: '+routingTests(createRouting));
