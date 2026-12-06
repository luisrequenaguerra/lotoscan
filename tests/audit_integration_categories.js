'use strict';
// Reference category mapping + published unit prizes; never call the old engine.
// All generated receipts are synthetic and use only the repository's official archive.
function audit(create,games){
 const report={},findings=[];
 const cent=x=>Math.round(Number(x)*100),validDraw=d=>d?.source?.provider==='SELAE'&&Array.isArray(d.issues)&&!d.issues.length;
 const pick=(w,h,size,max,exclude=[])=>[...w.slice(0,h),...Array.from({length:max},(_,i)=>i+1).filter(n=>!w.includes(n)&&!exclude.includes(n)).slice(0,size-h)].sort((a,b)=>a-b);
 const sel=(main,extra=[])=>({main,extra});
 const receipt=(game,d,extra)=>({game,drawDate:d.draw.date,drawCount:1,subscription:0,modality:'simple',amountCents:null,complements:{},evidence:{},...extra});
 const ev=(r,keys)=>({...r,evidence:Object.fromEntries(['game','drawDate','modality','selections',...keys].map(k=>[k,{source:'manual',state:'confirmed'}]))});
 const combinations=(a,k)=>{const out=[];function go(i,b){if(b.length===k){out.push(b);return;}for(let j=i;j<=a.length-(k-b.length);j++)go(j+1,[...b,a[j]]);}go(0,[]);return out;};
 const engine=create({games});
 function compare(code,d,kind,r,expected,periodic=[]){
  const stats=report[code];stats.cases++;
  const result=engine.check(r),cash=cent(result.prize),actualPeriodic=(result.periodic||[]).map(p=>[cent(p.monthly),p.months]);
  // The exceptional top prize has no certified payout reference yet.
  const unverified=expected===null;
  const ok=!unverified&&['won','lost','matched_unpaid'].includes(result.state)&&((expected>0||periodic.length)?result.state==='won':result.state!=='won')&&cash===expected&&JSON.stringify(actualPeriodic)===JSON.stringify(periodic);
  if(ok){stats.passed++;return;}
  const promotion=code==='EDMS'&&d.draw.date==='2026-12-03'&&d.prizes[0]?.amount_eur==='18000000'&&result.state==='pending';
  if(promotion)stats.blocked++;else stats.failed++;
  findings.push({game:code,date:d.draw.date,kind,expectedCents:expected,expectedPeriodic:periodic,state:result.state,actualCents:Number.isFinite(cash)?cash:null,knownBlock:promotion,message:result.days?.[0]?.message||result.message});
 }
 for(const code of ['EMIL','BONO','LAPR','ELGR','EDMS']){
  report[code]={draws:0,cases:0,passed:0,blocked:0,failed:0};
  for(const d of Object.values(games[code]||{}).filter(validDraw)){
   report[code].draws++;
   const w=d.result,rows=d.prizes.filter(p=>p.product===code),amount=i=>i?cent(rows[i-1].amount_eur):0;
   if(code==='EMIL'){
    const map=[[5,2],[5,1],[5,0],[4,2],[4,1],[3,2],[4,0],[2,2],[3,1],[3,0],[1,2],[2,1],[2,0]];
    const losingCode=w.millon.combinacion==='ZZZ99999'?'AAA00000':'ZZZ99999';
    for(let i=0;i<map.length;i++){const [h,s]=map[i];compare(code,d,'category '+(i+1),ev(receipt('euromillones',d,{selections:[sel(pick(w.numbers,h,5,50),pick(w.stars,s,2,12))],complements:{elMillon:losingCode}}),['complements.elMillon']),amount(i+1));}
    compare(code,d,'Millón only',ev(receipt('euromillones',d,{selections:[sel(pick(w.numbers,0,5,50),pick(w.stars,0,2,12))],complements:{elMillon:w.millon.combinacion}}),['complements.elMillon']),cent(d.prizes.find(p=>p.product==='EL_MILLON').amount_eur));
    const numbers=[...w.numbers,...pick(w.numbers,0,1,50)],stars=w.stars;
    const total=combinations(numbers,5).reduce((sum,a)=>sum+amount(map.findIndex(([h,s])=>h===a.filter(n=>w.numbers.includes(n)).length&&s===2)+1),0);
    compare(code,d,'multiple 6+2',ev(receipt('euromillones',d,{modality:'multiple',selections:[sel(numbers,stars)],complements:{elMillon:Array.from({length:6},(_,i)=>'ZZZ'+String(20000+i))}}),['complements.elMillon']),total);
   }else if(code==='BONO'||code==='LAPR'){
    const bono=code==='BONO',game=bono?'bonoloto':'primitiva',lose=pick(w.numbers,0,6,49,[w.complementary]),wrong=(w.reintegro+1)%10;
    const category=(a,refund)=>{const h=a.filter(n=>w.numbers.includes(n)).length,c=a.includes(w.complementary);return bono?(h===6?1:h===5?(c?2:3):h===4?4:h===3?5:0):(h===6?(refund?1:2):h===5?(c?3:4):h===4?5:h===3?6:0);};
    const basePrize=(a,refund)=>{const i=category(a,refund);return amount(i)+(!bono&&i===1?amount(2):0);};
    const make=(a,refund,joker=null)=>{const r=receipt(game,d,{modality:bono?'several':'simple',selections:bono?[sel(a),sel(lose)]:[sel(a)],complements:bono?{reintegro:refund}:{reintegro:refund,joker},...(bono?{}:{combinationCount:1})});return bono?ev(r,['complements.reintegro']):r;};
    for(const [h,c] of [[6,false],[5,true],[5,false],[4,false],[3,false],[2,false],[0,false]]){
     const a=c?[...w.numbers.slice(0,5),w.complementary].sort((a,b)=>a-b):pick(w.numbers,h,6,49,[w.complementary]);
     for(const refund of [false,true])compare(code,d,'hits '+h+' comp '+c+' refund '+refund,make(a,refund?w.reintegro:wrong),basePrize(a,refund)+(refund?amount(bono?6:7)*(bono?2:1):0));
    }
    const a=[...w.numbers,pick(w.numbers,0,1,49,[w.complementary])[0]].sort((a,b)=>a-b),rows7=combinations(a,6);
    let multiple=receipt(game,d,{modality:'multiple',selections:[sel(a)],complements:bono?{reintegro:w.reintegro}:{reintegro:w.reintegro,joker:null},...(bono?{multipleSize:7}:{combinationCount:7})});
    if(bono)multiple=ev(multiple,['complements.reintegro']);
    compare(code,d,'multiple 7',multiple,rows7.reduce((sum,a)=>sum+basePrize(a,true),0)+7*amount(bono?6:7));
    if(!bono){
     const winner=String(w.joker.combinacion).padStart(7,'0'),flip=c=>String((Number(c)+1)%10),jr=d.prizes.filter(p=>p.product==='JOKER');
     // Annex II fixed amounts remain published even if recorded winners = 0.
     const table=[0,100,500,5000,30000,100000,1000000,100000000];
     for(let p=0;p<=6;p++)for(let q=0;q<=6-p;q++){
      const codeJ=winner.slice(0,p)+[...winner.slice(p,7-q)].map(flip).join('')+(q?winner.slice(7-q):'');
      const top=Math.max(p,q),published=top&&cent(jr[7-top]?.amount_eur)>0;
      compare(code,d,'Joker '+p+'+'+q,make(lose,wrong,codeJ),published?table[p]+table[q]:0);
     }
     compare(code,d,'Joker full',make(lose,wrong,winner),cent(jr[0].amount_eur)>0?100000000:0);
    }
   }else{
    const gordo=code==='ELGR',game=gordo?'gordo':'eurodreams',max=gordo?54:40,size=gordo?5:6,extra=gordo?w.key_number:w.dream,other=gordo?(extra+1)%10:extra%5+1;
    for(let h=0;h<=size;h++)for(const match of [false,true]){
     const cat=gordo?(h>=2?(size-h)*2+(match?1:2):0):(h===6?(match?1:2):h>=2?8-h:0);
     let expected=amount(cat)+(gordo&&match?amount(9):0),periodic=[];
     if(!gordo&&cat>0&&cat<=2&&expected>0){
      const count=Number(rows[cat-1].winners_europe),limit=cat===1?3:12;
      if(cat===1&&d.draw.date==='2026-12-03'&&rows[0].amount_eur==='18000000')expected=null;
      else if(count<=limit){const months=cat===1?360:60;periodic=[[expected/months,months]];expected=0;}
     }
     compare(code,d,'hits '+h+' extra '+match,receipt(game,d,{selections:[sel(pick(w.numbers,h,size,max),[match?extra:other])],combinationCount:1}),expected,periodic);
    }
   }
  }
 }
 return {report,findings};
}
if(typeof module==='object'&&module.exports)module.exports={audit};
if(typeof require==='function'&&require.main===module){
 const fs=require('node:fs'),games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8')).games;
 const result=audit(require('../integration/prize-engine.js').createPrizeEngine,games);
 console.log(JSON.stringify(result,null,2));
 if(Object.values(result.report).some(x=>x.failed||!x.draws))process.exitCode=1;
}
