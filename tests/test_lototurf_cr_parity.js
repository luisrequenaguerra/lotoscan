// Compare identical historical receipts with and without the obsolete flag.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {createPrizeEngine}=require('../integration/prize-engine.js');
const before=JSON.parse(fs.readFileSync(process.argv[2],'utf8')).games;
const after=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8')).games;
const hipica=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json','utf8'));
(async()=>{
 const {drawQuality}=await import('../notifications/server/publication-quality.mjs');
 const cases=[false,true].map(strictHorseEvidence=>[
  createPrizeEngine({games:before,hipica,strictHorseEvidence}),
  createPrizeEngine({games:after,hipica,strictHorseEvidence})
 ]);
 let n=0,quality=0;
 for(const [date,row] of Object.entries(after.LOTU)){
  const prev=before.LOTU[date],w=row.result;
  assert.deepEqual(row.issues,[]);
  assert.equal(drawQuality('LOTU',date,prev,hipica[date]),drawQuality('LOTU',date,row,hipica[date]));
  quality++;
  for(let hits=0;hits<=6;hits++){
   const main=w.numbers.slice(0,hits).concat(Array.from({length:31},(_,i)=>i+1).filter(x=>!w.numbers.includes(x)).slice(0,6-hits));
   for(let horse=1;horse<=12;horse++){
    for(const reintegro of [w.reintegro,(w.reintegro+1)%10]){
     const r={game:'lototurf',drawDate:date,drawCode:null,drawCount:1,subscription:0,modality:'simple',amountCents:null,selections:[{main,extra:[horse]}],combinationCount:1,complements:{reintegro},evidence:{}};
     for(const [a,b] of cases){
      const x=a.check(r),y=b.check(r);
      // A returned draw includes the issue array itself, so compare the actual
      // settlement fields, rather than expecting the old metadata to remain.
      const summary=v=>({state:v.state,prize:v.prize,components:v.components,message:v.message,category:v.category,days:v.days?.map(d=>({state:d.state,prize:d.prize,components:d.components,message:d.message}))});
      assert.deepEqual(summary(x),summary(y),date+' '+hits+' '+horse+' '+reintegro);
      n++;
     }
    }
   }
  }
 }
 console.log('LOTU_SETTLEMENT_PARITY',n,'QUALITY_PARITY',quality);
})().catch(err=>{console.error(err);process.exit(1)});
