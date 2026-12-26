'use strict';
// Local-only regression: compare overlapping ordinary settlements against the
// previous UI and test intentionally expanded rules against published rows.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {createPrizeEngine}=require('../integration/prize-engine.js');
const games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8')).games;
const hipica=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json','utf8'));
const html=fs.readFileSync('tests/fixtures/legacy-production-index.txt','utf8'),start=html.indexOf('function officialUiCheck(t)'),end=html.indexOf('loadOfficialUi();',start);
assert(start>=0&&end>start);
const legacy=vm.createContext({OFFICIAL_DRAWS_UI:games,ticketEntries:t=>t.entries,reviewNumbers062:(v,n,max)=>{const a=Array.isArray(v)?v.map(Number):String(v??'').match(/\d+/g)?.map(Number)||[];return a.length===n&&new Set(a).size===n&&a.every(x=>Number.isInteger(x)&&x>=1&&x<=max)?a:null;}});
vm.runInContext(html.slice(start,end),legacy);
const engine=createPrizeEngine({games,hipica});
const names={BONO:'bonoloto',LAPR:'primitiva',EMIL:'euromillones',ELGR:'gordo',EDMS:'eurodreams',LAQU:'quiniela',QGOL:'quinigol',LOTU:'lototurf',QUPL:'quintuple'};
const settled=s=>['won','lost','matched_unpaid'].includes(s);
const cents=n=>Math.round(n*100),out=[],stats={},fail=[];
const add=(code,kind)=>{const s=stats[code]??={cases:0,parity:0,expanded:0,unresolved:0,failures:0};s.cases++;s[kind]++;};
const summary=x=>({state:x?.state,prize:x?.prize,message:x?.message,days:x?.days?.map(d=>({state:d.state,message:d.message}))});
function check(code,r,expected,label){
 let a;try{
 const valid=engine.validate(r);assert.equal(valid.ready,true,JSON.stringify(valid));
 a=engine.check(r);
 assert.ok(['won','lost','matched_unpaid','pending','review'].includes(a.state));
 if(expected?.state==='pending'&&a.state==='pending'){add(code,'unresolved');return;}
 if(!expected||expected.state!==a.state||settled(a.state)&&cents(a.prize)!==cents(expected.prize))throw Error('Result mismatch');
 if(expected.periodic){assert.equal(a.periodic?.length,1);assert.equal(a.periodic[0].monthly,expected.periodic.monthly);assert.equal(a.periodic[0].months,expected.periodic.months);}
 if(settled(a.state)){
  const components=a.days?a.days.flatMap(d=>d.components||[]):a.components||[];
  assert.equal(components.reduce((s,c)=>s+cents(c.amount??0),0),cents(a.prize),'cash breakdown');
 }
 add(code,label==='legacy'?'parity':'expanded');
 }catch(e){add(code,'failures');fail.push({code,date:r.drawDate,label,expected:summary(expected),actual:summary(a),error:e.message,receipt:r});}
}
const old=(r,entries,extra,other={})=>legacy.officialUiCheck({game:r.game,date:r.drawDate,modality:'simple',entries,extra,...other});
const definitive=(prize,matched=true)=>({state:prize>0?'won':matched?'matched_unpaid':'lost',prize});
const base=(game,date)=>({game,drawDate:date,drawCode:null,drawCount:1,subscription:0,modality:'simple',amountCents:null,complements:{},evidence:{}});
const confirm=(r,...extra)=>{for(const k of ['game','drawDate','modality','selections',...extra])r.evidence[k]={source:'manual',state:'confirmed'};return r;};
const replace=(win,hits,max,excluded=[])=>win.slice(0,hits).concat(Array.from({length:max},(_,i)=>i+1).filter(n=>!win.includes(n)&&!excluded.includes(n)).slice(0,win.length-hits));
const join=a=>a.join(' '),row=(d,n)=>d.prizes.filter(p=>p.product===d.draw.game_id)[n-1];
const other=(x,min,max)=>x===max?min:x+1;
// Official SELAE notes independently confirm accumulation and zero-payment
// rules. Never infer a zero award from a missing or invalid amount.
// Quiniela 02/12/26: 13,286.41 + 3,657.33 = 16,943.74 EUR.
// https://www.loteriasyapuestas.es/f/loterias/documentos/Quiniela/Notas%20de%20prensa/NOTA_DE_PRENSA_LA_QUINIELA_02_12_26.pdf
// Quinigol 25/11/26: 49,598 two-hit entries, no payment under rule 7.6.
// https://www.loteriasyapuestas.es/f/loterias/documentos/El%20Quinigol/Notas%20de%20prensa/NOTA_DE_PRENSA_EL_QUINIGOL_25_11_26.pdf
function publishedCents(d,n){
 const p=row(d,n);assert(p&&/^\d+(?:\.\d{1,2})?$/.test(String(p.amount_eur))&&/^\d+$/.test(String(p.winners)),'Missing official prize row');
 return cents(Number(p.amount_eur));
}
function sportsExpected(d,categories){
 if(!categories.length)return definitive(0,false);
 return definitive(categories.reduce((sum,n)=>sum+publishedCents(d,n),0)/100);
}
assert.equal(sportsExpected(games.LAQU['2026-12-02'],[1,2]).prize,16943.74);
assert.equal(sportsExpected(games.LAQU['2026-12-02'],[5]).prize,0);
assert.equal(sportsExpected(games.LAQU['2026-12-02'],[6]).prize,0);
assert.equal(sportsExpected(games.QGOL['2026-11-25'],[5]).prize,0);
for(const [code,game] of Object.entries(names)){
 const draws=Object.entries(games[code]).filter(([date,d])=>date.startsWith('2026-')&&d.source?.provider==='SELAE'&&Array.isArray(d.issues)&&d.issues.every(i=>code==='LOTU'&&i==='lototurf_C_R_semantics_pending_validation')).sort(([a],[b])=>b.localeCompare(a));
 // Use the latest twelve validated snapshots per game, including all ordinary
 // hit levels for those snapshots. Missing official fields are not invented.
 assert.ok(draws.length,code+' missing official data');
 for(const [date,d] of draws.slice(0,12)){
  const w=d.result,b=base(game,date);
  if(['BONO','LAPR','EMIL','ELGR','EDMS','LOTU'].includes(code)){
   const max={BONO:49,LAPR:49,EMIL:50,ELGR:54,EDMS:40,LOTU:31}[code];
   const win=w.numbers;
   for(let h=0;h<=win.length;h++){
    const main=replace(win,h,max,[w.complementary]);
    const r={...b,selections:[{main,extra:[]}],combinationCount:1,complements:{},evidence:{}};
    if(code==='BONO'){
     const second=replace(win,0,max,[w.complementary]);r.modality='several';r.selections.push({main:second,extra:[]});r.combinationCount=2;
     const refund=other(w.reintegro,0,9);r.complements.reintegro=refund;confirm(r,'complements.reintegro');
     check(code,r,old(r,[join(main),join(second)],String(refund)),'legacy');
     // Reintegro is paid per actual combination, not left unresolved.
     if(h===0){const rr={...r,complements:{reintegro:w.reintegro}};check(code,rr,definitive(2*Number(row(d,6).amount_eur)),'two-entry refund');}
    }else if(code==='LAPR'){
     const refund=other(w.reintegro,0,9);r.complements={reintegro:refund,joker:null};
     check(code,r,old(r,[join(main)],String(refund)),'legacy');
     if(h===0){const j=w.joker?.combinacion;if(/^\d{7}$/.test(String(j))){const rr={...r,complements:{...r.complements,joker:String(j)}};check(code,rr,old(rr,[join(main)],String(refund),{joker:String(j)}),'legacy');}}
    }else if(code==='EMIL'){
     const million=String(w.millon?.combinacion??'');if(!/^[A-Z]{3}\d{5}$/.test(million))continue;
     for(let sh=0;sh<=2;sh++){
      const stars=replace(w.stars,sh,12),elMillon=h===0&&sh===0?million:million==='ZZZ99999'?'AAA00000':'ZZZ99999';
      const rr={...r,selections:[{main,extra:stars}],complements:{elMillon},evidence:{}};confirm(rr,'complements.elMillon');
      check(code,rr,old(rr,[join(main)],join(stars),{elMillon}),'legacy');
     }
    }else if(code==='ELGR'){
     for(const key of [other(w.key_number,0,9),w.key_number]){
      const rr={...r,selections:[{main,extra:[key]}]},expected=old(rr,[join(main)],String(key));
      if(key===w.key_number&&h>=2&&settled(expected.state))check(code,rr,definitive((cents(expected.prize)+cents(Number(row(d,9).amount_eur)))/100),'accumulated refund');
      else check(code,rr,expected,'legacy');
     }
    }else if(code==='EDMS'){
     const dream=other(w.dream,1,5),rr={...r,selections:[{main,extra:[dream]}]};
     if(h<6)check(code,rr,old(rr,[join(main)],String(dream)),'legacy');
     else for(const [n,value,limit,months] of [[1,w.dream,3,360],[2,dream,12,60]]){
      const p=row(d,n),eu=Number(p.winners_europe),total=Number(p.amount_eur),rr={...r,selections:[{main,extra:[value]}]};
      const expected=eu===0?definitive(0):eu<=limit?{state:'won',prize:0,periodic:{monthly:total/months,months}}:definitive(total);
      check(code,rr,expected,'periodic or capped cash award');
     }
    }else if(code==='LOTU'){
     // Use the official winner directly to avoid unsupported inference about
     // withdrawn horses. The separate hípica regression covers substitutions.
     const horse=w.complementary,refund=other(w.reintegro,0,9);
     const rr={...r,selections:[{main,extra:[horse]}],complements:{reintegro:refund}};
     check(code,rr,old(rr,[join(main)],String(horse),{horse:String(horse),reintegro:String(refund)}),'legacy');
    }
   }
  }else if(code==='LAQU'){
   const signs=w.quiniela_signs,pleno=String(w.pleno_15).replace(/-/g,'').split('');
   if(!Array.isArray(signs)||signs.length!==14||pleno.length!==2)continue;
   const losing=signs.map(v=>v==='1'?'2':'1');
   for(let h=0;h<=14;h++){
    const col=signs.map((v,i)=>i<h?v:losing[i]);
    const r={...b,modality:'several',columns:[col,losing],pleno,elige:null,marked:[],conditions:{},jornada:'',season:''};
    const previous=old(r,[col.join(''),losing.join('')],pleno.join('-'));
    const categories=h===14?[1,2]:h>=10?[16-h]:[];
    const expected=sportsExpected(d,categories);
    // Norm 7.5/7.6: 11/10-hit categories may explicitly pay zero;
    // Pleno al 15 adds to (rather than replaces) the 14-hit category.
    const zeroWithWinners=categories.some(n=>[5,6].includes(n)&&publishedCents(d,n)===0&&Number(row(d,n).winners)>0);
    if(h===14||zeroWithWinners)check(code,r,expected,h===14?'Pleno al 15 + 14 hits':'official nonpayable category');
    else{assert.equal(previous.state,expected.state);assert.equal(cents(previous.prize),cents(expected.prize));check(code,r,previous,'legacy');}
   }
  }else if(code==='QGOL'){
   const win=w.quinigol_scores.map(x=>String(x).replace(/-/g,''));
   for(let h=0;h<=6;h++){
    const col=win.map((v,i)=>[i<h?v:v==='00'?'11':'00']);
    const r={...b,columns:[col],jornada:'',season:''};
    const previous=old(r,[col.map(x=>x[0].split('').join('-')).join(', ')],'');
    const categories=h>=2?[7-h]:[];
    const expected=sportsExpected(d,categories);
    // The old UI cannot represent zero-payment categories with winners.
    // The official 16/12/26 QGOL scrutiny includes BOTH 3 and 2 hits at zero.
    // Compare every such category directly to the official amount instead.
    if(categories.some(n=>publishedCents(d,n)===0&&Number(row(d,n).winners)>0))check(code,r,expected,'official nonpayable category');
    else{assert.equal(previous.state,expected.state);assert.equal(cents(previous.prize),cents(expected.prize));check(code,r,previous,'legacy');}
   }
  }else if(code==='QUPL'){
   const picks=[...w.races,w.second_fifth_race],r={...b,picks:picks.map(n=>[n])};
   const special=Number(row(d,1).amount_eur),first=Number(row(d,2).amount_eur);
   check(code,r,special>0?{state:'pending'}:definitive(first),'first category, no guessed special award');
  }
 }
 assert.ok(stats[code]?.cases>0,code+' no comparison cases');
}
console.log('Nine-game comparison summary: '+JSON.stringify(stats));
if(fail.length){console.error('Unexplained discrepancies by game: '+JSON.stringify(Object.fromEntries(Object.keys(names).map(k=>[k,fail.filter(f=>f.code===k).length]))));for(const code of Object.keys(names))for(const f of fail.filter(f=>f.code===code).slice(0,3))console.error(JSON.stringify(f));}
assert.equal(fail.length,0,'unresolved comparison discrepancies');
