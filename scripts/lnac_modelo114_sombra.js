'use strict';
// Candidate ONLY: do not import from production or relabel model 113.
// SELAE dossier Navidad 2026, printed p.71 (PDF p.73), programme 6 Jan 2027:
// https://www.loteriasyapuestas.es/f/loterias/documentos/Loter%C3%ADa%20Nacional/Dossier%20de%20prensa/DOSSIER-NAVIDAD-2026.pdf#page=73
// Amounts below are integer cents per tenth, not per series.
function prepare114Shadow(d) {
  const digits=(s,k)=>typeof s==='string' && s.length===k && /^[0-9]+$/.test(s);
  function item(x,k,p) {
    if(!x || !digits(x.decimo,k) || x.prize!==p) throw Error('Invalid prize');
    return x.decimo;
  }
  function group(key,k,p,count) {
    if(!Array.isArray(d[key]) || d[key].length!==count) throw Error(key);
    const ns=d[key].map(x=>item(x,k,p));
    if(new Set(ns).size!==count) throw Error(key+' duplicates');
    return ns;
  }
  if(!d || d.modelDraw!==114 || d.drawIdSorteo!=='1333909001' ||
     typeof d.fechaSorteo!=='string' || d.fechaSorteo.slice(0,10)!=='2027-01-06' ||
     d.precioDecimo!==20 || d.premioEspecial!==null) throw Error('Unsupported identity');
  const a=item(d.primerPremio,5,20000000), b=item(d.segundoPremio,5,7500000),
        c=group('tercerosPremios',5,2500000,1)[0];
  if(new Set([a,b,c]).size!==3) throw Error('Principal duplicates');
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
    modelDraw:114,drawIdSorteo:'1333909001',fechaSorteo:'2027-01-06T12:00:00Z',
    precioDecimo:20,premioEspecial:null,
    primerPremio:item('00000',20000000),segundoPremio:item('34567',7500000),
    tercerosPremios:group(['76543'],2500000),
    extraccionesDeCuatroCifras:group(['1234','9876'],35000),
    extraccionesDeTresCifras:group(Array.from({length:14},(_,i)=>String(100+i)),10000),
    extraccionesDeDosCifras:group(['21','22','23','24','25'],4000),
    reintegros:group(['0','1','2'],2000),
    cuartosPremios:[],quintosPremios:[],extraccionesDeCincoCifras:[]
  };
  const f=prepare114Shadow(fixture);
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
    assert.throws(()=>prepare114Shadow({...fixture,...bad}));
  assert.throws(()=>f('1234'));
  console.log('MODEL_114_SHADOW_OK',JSON.stringify({numbers:100000,totalBaseCents:total,prizeEvents:Object.values(counts).reduce((a,b)=>a+b,0),publicationAllowed:false}));
}
if(require.main===module)selfTest();
module.exports={prepare114Shadow};
