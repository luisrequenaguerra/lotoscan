'use strict';
// Dedicated model 114. Calculation alone never authorizes publication.
// SELAE dossier Navidad 2026, printed p.71 (PDF p.73), programme 6 Jan 2027:
// https://www.loteriasyapuestas.es/f/loterias/documentos/Loter%C3%ADa%20Nacional/Dossier%20de%20prensa/DOSSIER-NAVIDAD-2026.pdf#page=73
// Amounts below are integer cents per tenth, not per series.
function prepare114(d) {
  const digits=(s,k)=>typeof s==='string' && s.length===k && /^[0-9]+$/.test(s);
  function item(x,k,p) {
    if(!x || !digits(x.decimo,k) || x.prize!==p) throw Error('Invalid prize');
    return x.decimo;
  }
  function group(key,k,p,count) {
    if(!Array.isArray(d[key]) || d[key].length!==count) throw Error(key);
    const ns=d[key].map(x=>item(x,k,p));
    if(key==='reintegros' && new Set(ns).size!==count) throw Error(key+' duplicates');
    return ns;
  }
  if(!d || d.modelDraw!==114 || d.drawIdSorteo!=='1333909001' ||
     String(d.nombreDelSorteo||'').trim().replace(/\s+/g,' ')!=='SORTEO EXTRAORDINARIO DE "EL NIÑO"' ||
     typeof d.fechaSorteo!=='string' || d.fechaSorteo.slice(0,10)!=='2027-01-06' ||
     d.precioDecimo!==20 || d.premioEspecial!==null) throw Error('Unsupported identity');
  const a=item(d.primerPremio,5,20000000), b=item(d.segundoPremio,5,7500000),
        c=group('tercerosPremios',5,2500000,1)[0];
  const groups=[
    ['extraccionesDeCuatroCifras',4,35000,2],
    ['extraccionesDeTresCifras',3,10000,14],
    ['extraccionesDeDosCifras',2,4000,5],
    ['reintegros',1,2000,3]
  ].map(([key,k,p,count])=>[group(key,k,p,count),p,key]);
  if(!groups[3][0].includes(a.slice(-1)) ||
     ['cuartosPremios','quintosPremios','extraccionesDeCincoCifras'].some(k=>!Array.isArray(d[k])||d[k].length))
    throw Error('Unsupported structure');
  return n=>{
    if(!digits(n,5)) throw Error('Invalid number');
    const hits=[];
    const add=(category,cents)=>hits.push({category,cents});
    [[a,20000000,100000],[b,7500000,50000],[c,2500000,31000]].forEach(([w,p,approx],i)=>{
      if(n===w){add('principal_'+i,p);return;}
      if(n.slice(0,3)===w.slice(0,3))add('centena_'+i,10000);
      if([1,99999].includes((Number(n)-Number(w)+100000)%100000))add('aproximacion_'+i,approx);
      if(i<2 && n.slice(-3)===w.slice(-3))add('terminacion3_'+i,10000);
      if(i===0 && n.slice(-2)===w.slice(-2))add('terminacion2_'+i,10000);
    });
    for(const [ns,p,key] of groups)for(const s of ns)
      if(n.endsWith(s) && !(key==='reintegros' && n===a && s===a.slice(-1)))add(key,p);
    return {cents:hits.reduce((s,h)=>s+h.cents,0),hits};
  };
}

function selfTest(){
  const assert=require('node:assert/strict');
  const item=(decimo,prize)=>({decimo,prize});
  const group=(ns,p)=>ns.map(n=>item(n,p));
  // Entirely synthetic numbers, never represented as actual results.
  const fixture={
    modelDraw:114,nombreDelSorteo:'SORTEO EXTRAORDINARIO DE "EL NIÑO"',drawIdSorteo:'1333909001',fechaSorteo:'2027-01-06T12:00:00Z',
    precioDecimo:20,premioEspecial:null,
    primerPremio:item('00000',20000000),segundoPremio:item('34567',7500000),
    tercerosPremios:group(['76543'],2500000),
    extraccionesDeCuatroCifras:group(['1234','9876'],35000),
    extraccionesDeTresCifras:group(Array.from({length:14},(_,i)=>String(100+i)),10000),
    extraccionesDeDosCifras:group(['21','22','23','24','25'],4000),
    reintegros:group(['0','1','2'],2000),
    cuartosPremios:[],quintosPremios:[],extraccionesDeCincoCifras:[]
  };
  const f=prepare114(fixture);
  const hits=(n,key)=>f(n).hits.filter(x=>x.category===key).map(x=>x.cents);
  assert.deepEqual(hits('99999','aproximacion_0'),[100000]);
  assert.deepEqual(hits('00001','aproximacion_0'),[100000]);
  assert.deepEqual(hits('34566','aproximacion_1'),[50000]);
  assert.deepEqual(hits('76544','aproximacion_2'),[31000]);
  assert.deepEqual(hits('76542','aproximacion_2'),[31000]);
  assert.deepEqual(hits('00000','reintegros'),[]);
  assert.deepEqual(hits('12000','terminacion3_0'),[10000]);
  assert.deepEqual(hits('12000','terminacion2_0'),[10000]);
  assert.deepEqual(hits('34500','centena_1'),[10000]);
  assert.deepEqual(hits('76500','centena_2'),[10000]);
  assert.equal(f('00000').cents,20000000);
  assert.equal(f('76543').cents,2500000);
  assert.equal(f('34567').cents,7500000);
  // Overlaps must accumulate: four-digit extraction and other categories.
  assert.deepEqual(hits('01234','extraccionesDeCuatroCifras'),[35000]);
  assert.deepEqual(hits('00101','extraccionesDeTresCifras'),[10000]);
  assert.deepEqual(hits('00101','reintegros'),[2000]);
  const counts={};
  let total=0;
  for(let i=0;i<100000;i++){
    const r=f(String(i).padStart(5,'0'));
    assert(Number.isSafeInteger(r.cents)&&r.cents>=0);
    total+=r.cents;
    for(const h of r.hits)counts[h.category]=(counts[h.category]||0)+1;
  }
  assert.equal(total,140000000);
  assert.equal(Object.values(counts).reduce((a,b)=>a+b,0),37922);
  for(const [k,v] of Object.entries({principal_0:1,principal_1:1,principal_2:1,aproximacion_0:2,aproximacion_1:2,aproximacion_2:2,centena_0:99,centena_1:99,centena_2:99,terminacion3_0:99,terminacion3_1:99,terminacion2_0:999,extraccionesDeCuatroCifras:20,extraccionesDeTresCifras:1400,extraccionesDeDosCifras:5000,reintegros:29999}))assert.equal(counts[k],v,k);
  for(const bad of [{modelDraw:113},{modelDraw:108},{drawIdSorteo:'9999999999'},{fechaSorteo:'2027-01-07'},{precioDecimo:15},{tercerosPremios:[]},{reintegros:group(['1','2','3'],2000)}])
    assert.throws(()=>prepare114({...fixture,...bad}));
  assert.throws(()=>f('1234'));
  console.log('MODEL_114_SHADOW_OK',JSON.stringify({numbers:100000,totalBaseCents:total,prizeEvents:Object.values(counts).reduce((a,b)=>a+b,0),publicationAllowed:false}));
}

/* Independent ledger audit: build a table by distributing each official prize
 * across its recipients, rather than calculating matches for each ticket.
 * Fixtures are never written to resultados/ or treated as certified results.
 */
function ledger(d,model){
  const cents=new Int32Array(100000), events=new Uint16Array(100000);
  const add=(n,p)=>{cents[n]+=p;events[n]++;};
  const suffix=(n,mod,p,except=-1)=>{for(let x=n%mod;x<100000;x+=mod)if(x!==except)add(x,p);};
  const principals=[d.primerPremio,d.segundoPremio,d.tercerosPremios[0]];
  const amounts=[20000000,7500000,2500000];
  const approx=model===114?[100000,50000,31000]:[120000,61000,0];
  principals.forEach((v,i)=>{
    const n=Number(v.decimo);
    add(n,amounts[i]);
    const first=Math.floor(n/100)*100;
    for(let x=first;x<first+100;x++)if(x!==n)add(x,10000);
    if(approx[i]){add((n+99999)%100000,approx[i]);add((n+1)%100000,approx[i]);}
    if(i<2)suffix(n,1000,10000,n);
    if(i===0)suffix(n,100,10000,n);
  });
  for(const [k,mod,p] of [['extraccionesDeCuatroCifras',10000,35000],['extraccionesDeTresCifras',1000,10000],['extraccionesDeDosCifras',100,4000]]){
    for(const row of d[k])suffix(Number(row.decimo),mod,p);
  }
  const a=Number(principals[0].decimo);
  for(const row of d.reintegros)suffix(Number(row.decimo),10,2000,Number(row.decimo)===a%10?a:-1);
  return {cents,events};
}

/* Validates an actual candidate payload offline, with a second implementation
 * and full per-number reconciliation. This is NOT official certification.
 */
function validate114(d){
  const calculate=prepare114(d);
  const expected=ledger(d,114);
  let total=0, events=0, distinct=0, accumulated=0;
  for(let i=0;i<100000;i++){
    const n=String(i).padStart(5,'0'), v=calculate(n);
    if(v.cents!==expected.cents[i]||v.hits.length!==expected.events[i])throw Error('Ledger disagreement: '+n);
    total+=v.cents;events+=v.hits.length;
    if(v.cents>0)distinct++;
    if(v.hits.length>1)accumulated++;
  }
  if(total!==140000000||events!==37922)throw Error('Official distribution mismatch');
  return {model:114,drawId:d.drawIdSorteo,date:d.fechaSorteo.slice(0,10),numbers:100000,totalBaseCents:total,prizeEvents:events,distinctWinningNumbers:distinct,accumulatedNumbers:accumulated,publicationAllowed:false,officialContrast:false};
}
function audit114(){
  const assert=require('node:assert/strict');
  const fs=require('node:fs');
  const path=require('node:path');
  const historical=JSON.parse(fs.readFileSync(path.join(__dirname,'../resultados/lnac/extra113_2026-01-06.json'),'utf8'));
  const historicalBytes=JSON.stringify(historical);
  const {prepare113}=require('./lnac_modelo113');
  const item=(decimo,prize)=>({decimo,prize});
  const group=(ns,p)=>ns.map(n=>item(n,p));
  const baseline={...historical,modelDraw:114,nombreDelSorteo:'SORTEO EXTRAORDINARIO DE "EL NIÑO"',drawIdSorteo:'1333909001',fechaSorteo:'2027-01-06T12:00:00.000Z'};
  // Deliberately discard the archived draw's proof and links.
  delete baseline.urlListadoOficial;
  delete baseline.lotoscan;
  const stress=(a,b,c)=>({...baseline,
    primerPremio:item(a,20000000),segundoPremio:item(b,7500000),
    tercerosPremios:group([c],2500000),
    extraccionesDeCuatroCifras:group(['0000','9999'],35000),
    extraccionesDeTresCifras:group(['000','001','002','009','099','100','101','102','123','345','555','890','998','999'],10000),
    extraccionesDeDosCifras:group(['00','01','02','98','99'],4000),
    reintegros:group([...new Set([a.slice(-1),'0','9','1','2'])].slice(0,3),2000)
  });
  const repeated=stress('00000','34567','76543');
  for(const key of ['extraccionesDeCuatroCifras','extraccionesDeTresCifras','extraccionesDeDosCifras'])repeated[key][1]={...repeated[key][0]};
  const fixtures=[baseline,stress('00000','00001','99999'),stress('99999','99998','00000'),stress('12300','12301','12302'),stress('00123','99123','11123'),stress('00000','00000','00000'),repeated];
  assert.equal(prepare114(repeated)('00000').hits.filter(h=>h.category==='extraccionesDeCuatroCifras').length,2);
  assert.equal(prepare114(fixtures[5])('00000').hits.filter(h=>h.category.startsWith('principal_')).length,3);
  let checked=0, accumulated=0;
  for(const d of fixtures){
    const report=validate114(d);
    assert.equal(report.totalBaseCents,140000000);
    assert.equal(report.publicationAllowed,false);
    const expected=ledger(d,114), calculate=prepare114(d);
    let total=0,events=0;
    for(let i=0;i<100000;i++){
      const n=String(i).padStart(5,'0'), v=calculate(n);
      assert.equal(v.cents,expected.cents[i],n);
      assert.equal(v.hits.length,expected.events[i],n);
      total+=v.cents;events+=v.hits.length;
      if(v.hits.length>1)accumulated++;
      checked++;
    }
    assert.equal(total,140000000);
    assert.equal(events,37922);
    const reversed={...d};
    for(const k of ['extraccionesDeCuatroCifras','extraccionesDeTresCifras','extraccionesDeDosCifras','reintegros'])reversed[k]=[...d[k]].reverse();
    const permuted=prepare114(reversed);
    for(let i=0;i<100000;i++){
      assert.equal(permuted(String(i).padStart(5,'0')).cents,expected.cents[i]);
      checked++;
    }
  }
  // Principal amounts are base amounts, not necessarily the total payable.
  const collision=fixtures[1], collisionCalc=prepare114(collision);
  assert(collisionCalc('00000').cents>collision.primerPremio.prize);
  assert(collisionCalc('00001').cents>collision.segundoPremio.prize);
  assert(collisionCalc('99999').cents>collision.tercerosPremios[0].prize);
  // Historical 113 remains separate: no reclassification or mutation.
  const ref=ledger(historical,113), calc113=prepare113(historical);
  for(let i=0;i<100000;i++){
    assert.equal(calc113(String(i).padStart(5,'0')).cents,ref.cents[i]);
    checked++;
  }
  assert.equal(ref.cents.reduce((a,b)=>a+b,0),140000000);
  assert.equal(JSON.stringify(historical),historicalBytes);
  assert.throws(()=>prepare114(historical));
  assert.throws(()=>prepare113(baseline));
  const invalid=[
    {modelDraw:'114'},{drawIdSorteo:1333909001},{fechaSorteo:'2026-01-06'},{precioDecimo:200},
    {primerPremio:null},{segundoPremio:baseline.primerPremio},
    {primerPremio:item('1234',20000000)},{primerPremio:item('12345',2000000)},
    {premioEspecial:{}},{tercerosPremios:[]},{cuartosPremios:[item('00000',1)]},
    {extraccionesDeTresCifras:baseline.extraccionesDeTresCifras.slice(1)},
    {extraccionesDeDosCifras:group(['00','01','02','03','4'],4000)},{reintegros:group([baseline.primerPremio.decimo.slice(-1),baseline.primerPremio.decimo.slice(-1),'1'],2000)},
    {reintegros:group(['4','5','6'],2000)}
  ];
  for(const patch of invalid)assert.throws(()=>prepare114({...baseline,...patch}));
  console.log('MODEL_114_INDEPENDENT_AUDIT_OK',JSON.stringify({fixtures:fixtures.length,comparisons:checked,accumulatedCases:accumulated,invalidPayloads:invalid.length,totalCentsPerFixture:140000000,publicationAllowed:false}));
}

if(require.main===module){
  if(process.argv.length===2){selfTest();audit114();}
  else if(process.argv.length===4&&process.argv[2]==='--validate'){
    try{console.log(JSON.stringify(validate114(JSON.parse(require('node:fs').readFileSync(process.argv[3],'utf8')))));}
    catch(e){console.error(e.message);process.exitCode=1;}
  }else{console.error('Usage: node lnac_modelo114_sombra.js [--validate file.json]');process.exitCode=1;}
}
module.exports={prepare114,validate114};
