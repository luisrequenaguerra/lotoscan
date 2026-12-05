'use strict';
function runTests(api){
  let n=0;
  function ok(c,m){if(!c)throw Error(m);}
  function eq(a,b){ok(JSON.stringify(a)===JSON.stringify(b),'No coincide: '+JSON.stringify([a,b]));}
  function throws(fn){let failed=false;try{fn()}catch{failed=true}ok(failed,'Se esperaba rechazo');}
  function test(label,fn){fn();n++;}
  const base={game:'primitiva',drawDate:'2026-12-31',drawCount:2,subscription:1,modality:'multiple',selections:[{main:[1,2,3,4,5,6,7],extra:[]}],complements:{joker:'0123456',reintegro:0},amountCents:1600,evidence:{}};
  const make=(r=base,id='r1',extra={})=>api.makeReceipt({id,receipt:r,validation:{ready:true},drawDates:r.drawCount===2?['2026-12-31','2027-01-02']:null,price:r.amountCents==null?{cents:null,source:'unknown'}:{cents:r.amountCents,source:'manual'},origin:'manual',createdAt:'2026-12-05T16:00:00Z',...extra});
  test('abono y año siguiente',()=>{let x=make();eq(x.receipt,base);eq(x.drawDates,['2026-12-31','2027-01-02']);ok(!('state' in x),'No persistir veredicto');});
  test('rechaza borrador, fecha imposible y NaN',()=>{throws(()=>make(base,'x',{validation:{ready:false}}));throws(()=>make({...base,drawDate:'2026-02-30'}));throws(()=>make({...base,amountCents:NaN}));});
  test('calendario no inventado',()=>{eq(make(base,'x',{drawDates:null}).drawDates,null);throws(()=>make(base,'x',{drawDates:['2026-12-31','2026-12-31']}));});
  test('no sustituye coste',()=>{throws(()=>make(base,'x',{price:{cents:1400,source:'tariff',rateId:'t'}}));throws(()=>make({...base,amountCents:null},'x',{price:{cents:1400,source:'tariff'}}));});
  test('preserva esquemas de diez juegos',()=>{
    const r={drawDate:'2027-01-02',modality:'several',amountCents:null};
    const examples=[
      {...r,game:'euromillones',selections:[{main:[1,2,3,4,5],extra:[1,2]},{main:[6,7,8,9,10],extra:[3,4]}],complements:{elMillon:['ABC12345','ABC12346']},relatedDraw:{date:r.drawDate,code:'1',count:1}},
      {...r,game:'bonoloto',multipleSize:7,selections:[{main:[1,2,3,4,5,6,7],extra:[]}],complements:{reintegro:0}},
      base,{...r,game:'eurodreams',selections:[{main:[1,2,3,4,5,6],extra:[1]}]},
      {...r,game:'gordo',selections:[{main:[1,2,3,4,5],extra:[0]}]},
      {...r,game:'quiniela',modality:'conditioned',columns:[Array(14).fill('1X')],pleno:['0','M'],elige:[1,2,3,4,5,6,7,8],marked:[1],conditions:{one:[1,2]},jornada:'1',season:'2026-2027'},
      {...r,game:'quinigol',modality:'multiple',columns:[Array.from({length:6},()=>['00','11'])]},
      {...r,game:'lototurf',selections:[{main:[1,2,3,4,5,6],extra:[1,2]}],complements:{reintegro:0}},
      {...r,game:'quintuple',picks:[[1],[2],[3],[4],[5,6],[7]]},
      {...r,game:'loteria_nacional',number:'00001',series:1,fractions:[1,2],fractionCount:2,drawCode:'001',printed:false}
    ];
    for(const x of examples)eq(make(x).receipt,x);
  });
  test('rechaza datos brutos y campos desconocidos',()=>{throws(()=>make({...base,raw:'synthetic'}));throws(()=>make({...base,evidence:{qrPayload:'synthetic'}}));throws(()=>make({...base,unknownField:1}));});
  test('copia anterior no destructiva, incluso duplicados',()=>{const t={id:1,game:'loteria_nacional',date:'2025-12-22',number:'00001',series:1,price:20,custom:{a:1}};const b={format:'lotoscan-backup',version:1,storageKey:api.LEGACY_KEY,tickets:[t,t]};const w=api.fromLegacyBackup(b);eq(w.records.map(x=>x.original),b.tickets);ok(w.records[0].id!==w.records[1].id,'IDs distintos');throws(()=>api.remove(w,w.records[0].id));});
  test('duplicados avisados, resguardos legítimos permitidos',()=>{let w=api.append(api.empty(),make()).wallet;eq(api.append(w,make()).status,'already_saved');let x=make(base,'r2');eq(api.append(w,x).status,'review_duplicate');w=api.append(w,x,{allowSimilar:true}).wallet;eq(w.records.length,2);throws(()=>api.append(w,make({...base,amountCents:1700})));});
  test('edición y eliminación conservan la colección de origen',()=>{const w=api.append(api.empty(),make()).wallet;const r=make({...base,amountCents:1700});const edited=api.replace(w,'r1',r);eq(edited.records[0].price.cents,1700);eq(w.records[0].price.cents,1600);eq(api.remove(edited,'r1').records.length,0);});
  test('persistencia aislada y fallo de almacenamiento',()=>{const m=new Map([[api.LEGACY_KEY,'original']]);const s={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};let a=api.read(s),w=api.append(a.wallet,make()).wallet;api.write(s,a.raw,w);eq(api.read(s).wallet,w);eq(m.get(api.LEGACY_KEY),'original');throws(()=>api.write(s,a.raw,w));const bad={...s,setItem(){throw Error('quota')}};throws(()=>api.write(bad,api.read(s).raw,api.empty()));eq(api.read(s).wallet,w);m.set(api.KEY,'bad');throws(()=>api.read(s));eq(m.get(api.KEY),'bad');});
  return n;
}
console.log('OK: '+runTests(require('../integration/wallet-v1.js'))+' grupos de pruebas de cartera');
