const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
function section(name,end){
 const start=html.indexOf('function '+name+'('),stop=html.indexOf(end,start);
 assert(start>=0&&stop>start,'Missing function '+name);
 return html.slice(start,stop);
}
const data=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8'));
const sandbox={OFFICIAL_DRAWS_UI:{}};
vm.createContext(sandbox);
vm.runInContext(section('reviewNumbers062','\nfunction reviewTicket062(')+'\n'+section('ticketEntries','\nfunction detailContent(')+'\n'+section('officialUiCheck','\nloadOfficialUi();'),sandbox);
const names={BONO:'bonoloto',LAPR:'primitiva',EMIL:'euromillones',ELGR:'gordo',EDMS:'eurodreams',LAQU:'quiniela',QGOL:'quinigol',LOTU:'lototurf',QUPL:'quintuple_plus'};
let controls=0,invalid=0;
const clone=x=>JSON.parse(JSON.stringify(x));
for(const [g,game] of Object.entries(names)){
 assert(Object.keys(data.games[g]).length>0,g+' missing historical fixtures');
 for(const [date,draw] of Object.entries(data.games[g])){
  const r=draw.result;
  const t={game,date,entries:[r.numbers?.join(' ')],extra:g==='EMIL'?r.stars.join(' '):g==='ELGR'?r.key_number:g==='EDMS'?r.dream:r.reintegro,elMillon:r.millon?.combinacion,horse:r.complementary,reintegro:r.reintegro};
  if(g==='LAQU'){t.entries=[r.quiniela_signs.join('')];t.extra=r.pleno_15}
  if(g==='QGOL')t.entries=[r.quinigol_scores.map(x=>x.replace('-','').split('').join('-')).join(',')];
  if(g==='QUPL')t.racePicks=[...r.races,r.second_fifth_race];
  const check=(d,ticket)=>{sandbox.OFFICIAL_DRAWS_UI[g]={[date]:d};return sandbox.officialUiCheck(ticket)};
  const original=check(draw,t);
  assert(!/categorías inválidas|Combinación oficial inválida|Estrellas oficiales inválidas|Complementario o reintegro oficial inválido/.test(original.message),g+' '+date+' historical integrity');
  controls++;
  const modes=['duplicate','missing','empty','amount','reordered'];
  if(['BONO','LAPR','EMIL'].includes(g))modes.push('duplicateNumber','outOfRange','badExtra');
  if(['BONO','LAPR'].includes(g))modes.push('badComplement');
  for(const mode of modes){
   const d=clone(draw),ticket=clone(t),rows=d.prizes.filter(x=>x.product===g);
   if(mode==='duplicate')d.prizes[d.prizes.indexOf(rows.at(-1))]={...rows[0]};
   if(mode==='missing')d.prizes.splice(d.prizes.indexOf(rows[0]),1);
   if(mode==='amount')rows.at(-1).amount_eur=null;
   if(mode==='reordered'){const i=d.prizes.indexOf(rows[0]),j=d.prizes.indexOf(rows[1]);[d.prizes[i],d.prizes[j]]=[d.prizes[j],d.prizes[i]]}
   if(mode==='empty'){ticket.entries=[];delete ticket.number;delete ticket.racePicks}
   if(mode==='duplicateNumber')d.result.numbers[1]=d.result.numbers[0];
   if(mode==='outOfRange')d.result.numbers[0]=99;
   if(mode==='badExtra'){if(g==='EMIL')d.result.stars=[1,1];else d.result.reintegro=10}
   if(mode==='badComplement')d.result.complementary=d.result.numbers[0];
   const result=check(d,ticket);
   assert.equal(result.state,'pending',g+' '+date+' '+mode);
   assert.equal(result.prize,undefined,g+' '+date+' '+mode+' must not assign prize');
   invalid++;
  }
 }
}
console.log('OK: '+controls+' historical integrity controls; '+invalid+' malformed input regressions');
