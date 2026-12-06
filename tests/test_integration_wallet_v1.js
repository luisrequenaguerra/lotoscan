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
  test('combina carteras con ID estable y conserva apuestas iguales con IDs distintos',()=>{
    const r=make(),other=make(base,'r2'),w=api.append(api.empty(),r).wallet,inc=api.append(api.append(api.empty(),r).wallet,other,{allowSimilar:true}).wallet;
    const result=api.merge(w,inc);eq([result.status,result.added,result.unchanged],['merged',1,1]);eq(result.wallet.records,[r,other]);eq(w.records,[r]);
    const repeated=api.merge(result.wallet,inc);eq([repeated.status,repeated.added,repeated.unchanged],['unchanged',0,2]);
  });
  test('un conflicto cancela toda la importación, aunque haya registros nuevos',()=>{
    const original=make(),changed=make({...base,amountCents:1700}),other=make(base,'r2');
    const w=api.append(api.empty(),original).wallet,inc=api.append(api.append(api.empty(),other).wallet,changed,{allowSimilar:true}).wallet;
    const result=api.merge(w,inc);eq([result.status,result.added,result.conflictCount],['conflict',0,1]);ok(!result.wallet,'No entregar una cartera parcialmente combinada');eq(w.records,[original]);
  });
  test('copia anterior opcional: conserva repeticiones y no duplica la misma copia',()=>{
    const t={id:1,game:'loteria_nacional',date:'2025-12-22',number:'00001'},u={...t,id:2,number:'00002'};
    const backup=tickets=>api.fromLegacyBackup({format:'lotoscan-backup',version:1,storageKey:api.LEGACY_KEY,tickets});
    const w=api.append(api.empty(),make()).wallet;
    const a=api.merge(w,backup([t,t]),{legacySnapshot:true});eq([a.added,a.legacyAdded], [2,2]);eq(a.wallet.records.slice(1).map(x=>x.original),[t,t]);
    const b=api.merge(a.wallet,backup([t,t,u]),{legacySnapshot:true});eq([b.added,b.unchanged], [1,2]);eq(b.wallet.records.slice(1).map(x=>x.original),[t,t,u]);
    eq(api.merge(b.wallet,backup([t,t,u]),{legacySnapshot:true}).status,'unchanged');eq(w.records.length,1);
  });
  test('rechaza copia dañada y no transforma la cartera actual',()=>{const w=api.append(api.empty(),make()).wallet;throws(()=>api.merge(w,{...api.empty(),records:[make(),make()]}));eq(w.records.length,1);});
  return n;
}
console.log('OK: '+runTests(require('../integration/wallet-v1.js'))+' grupos de pruebas de cartera');
