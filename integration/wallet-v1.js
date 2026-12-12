'use strict';
function createWalletAPI(){
  'use strict';
  const KEY='lotoscan_integration_wallet_v1', LEGACY_KEY='lotoscan_tickets_v010';
  const GAMES=new Set(['euromillones','bonoloto','primitiva','eurodreams','gordo','quiniela','quinigol','lototurf','quintuple','loteria_nacional']);
  const FIELDS=new Set('game drawDate drawCode drawCount subscription modality selections amountCents complements evidence relatedDraw multipleSize combinationCount columns pleno elige marked conditions jornada season picks number fractionCount series fractions productId estimatedUnitCents printedYearDigit printed printedDrawId printedModel'.split(' '));
  const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
  function jsonCopy(x,strictPrivacy=false){
    const stack=new Set();
    function visit(v){
      if(v===null||typeof v==='string'||typeof v==='boolean')return;
      if(typeof v==='number'&&Number.isFinite(v))return;
      if(typeof v!=='object'||stack.has(v))throw Error('Dato no serializable');
      if(!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)throw Error('Objeto no JSON');
      stack.add(v);
      for(const k of Object.keys(v)){
        if(['__proto__','prototype','constructor'].includes(k))throw Error('Campo no permitido');
        if(strictPrivacy&&/^(?:raw.*|.*payload.*|.*barcode.*|.*image.*|.*photo.*|.*security.*)$/i.test(k))throw Error('No guardar códigos brutos ni imágenes');
        visit(v[k]);
      }
      if(Array.isArray(v)&&Object.keys(v).length!==v.length)throw Error('Array no válido');
      stack.delete(v);
    }
    visit(x);
    const s=JSON.stringify(x);
    if(s.length>10000000)throw Error('Datos demasiado grandes');
    return JSON.parse(s);
  }
  function date(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
  const money=n=>Number.isSafeInteger(n)&&n>=0;
  function canonical(x){
    if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';
    if(object(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
    return JSON.stringify(x);
  }
  function validatePrice(price,r){
    if(!object(price)||!['manual','tariff','unknown'].includes(price.source)||!(price.cents===null||money(price.cents)))throw Error('Importe no válido');
    if(price.source==='unknown'&&price.cents!==null||price.source!=='unknown'&&price.cents===null)throw Error('Origen de importe incompatible');
    if(r.amountCents!=null&&(price.source!=='manual'||price.cents!==r.amountCents))throw Error('No sustituir importe indicado');
    if(price.source==='manual'&&r.amountCents!==price.cents)throw Error('Falta importe indicado');
    if(price.source==='tariff'&&(typeof price.rateId!=='string'||!price.rateId))throw Error('Falta versión de tarifa');
    return {cents:price.cents,source:price.source,rateId:price.source==='tariff'?price.rateId:null};
  }
  function makeReceipt({id,receipt,validation,drawDates=null,price,origin,createdAt}){
    if(typeof id!=='string'||!id||id.length>128)throw Error('Identificador no válido');
    if(typeof createdAt!=='string'||!Number.isFinite(Date.parse(createdAt)))throw Error('Fecha de alta no válida');
    if(!['manual','qr','barcode'].includes(origin))throw Error('Origen no válido');
    // The existing per-game validator must be called on the final reviewed draft.
    // This boundary does not independently certify game rules or authenticity.
    if(validation?.ready!==true)throw Error('El resguardo requiere revisión');
    const r=jsonCopy(receipt,true);
    if(!object(r)||!GAMES.has(r.game)||!date(r.drawDate)||typeof r.modality!=='string'||!r.modality||Object.keys(r).some(k=>!FIELDS.has(k)))throw Error('Modelo de resguardo no compatible');
    if(own(r,'amountCents')&&r.amountCents!==null&&!money(r.amountCents))throw Error('Importe indicado no válido');
    const count=r.drawCount??1;
    if(!Number.isSafeInteger(count)||count<1)throw Error('Cantidad de sorteos no válida');
    const dates=drawDates===null?null:jsonCopy(drawDates);
    if(dates!==null&&(!Array.isArray(dates)||dates.length!==count||dates[0]!==r.drawDate||dates.some((d,i)=>!date(d)||i>0&&d<=dates[i-1])))throw Error('Calendario no compatible');
    return {kind:'receipt',schemaVersion:1,id,createdAt,origin,receipt:r,drawDates:dates,price:validatePrice(price,r)};
  }
  function empty(){return {format:'lotoscan-integration-wallet',version:1,records:[]};}
  function validateWallet(w){
    if(!object(w)||w.format!==empty().format||w.version!==1||!Array.isArray(w.records))throw Error('Cartera de pruebas no compatible');
    const ids=new Set();
    for(const x of w.records){
      if(!object(x)||x.schemaVersion!==1||typeof x.id!=='string'||!x.id||ids.has(x.id)||!['legacy','receipt'].includes(x.kind))throw Error('Registro no válido o repetido');
      ids.add(x.id);
      if(x.kind==='legacy'){
        if(!object(x.original)||!own(x.original,'id')||typeof x.original.game!=='string'||typeof x.original.date!=='string')throw Error('Boleto anterior no válido');
      }else{
        const normalized=makeReceipt({...x,validation:{ready:true}});
        if(canonical(normalized)!==canonical(x))throw Error('Registro de resguardo incompatible');
      }
    }
    return w;
  }
  function fromLegacyBackup(backup){
    if(!object(backup)||backup.format!=='lotoscan-backup'||backup.version!==1||backup.storageKey!==LEGACY_KEY||!Array.isArray(backup.tickets)||backup.tickets.length>10000)throw Error('Copia de producción no compatible');
    // Preserve each row, even if IDs or contents coincide. This is a new test
    // snapshot, never a merge into an existing wallet or a write to production.
    const originals=jsonCopy(backup.tickets);
    return validateWallet({...empty(),records:originals.map((original,i)=>({kind:'legacy',schemaVersion:1,id:'legacy:'+i,original}))});
  }
  function fingerprint(x){
    if(x.kind!=='receipt')return null;
    const r={...x.receipt};
    for(const k of ['evidence','amountCents','estimatedUnitCents','combinationCount','printed','printedYearDigit','printedDrawId','printedModel'])delete r[k];
    return canonical(r);
  }
  function append(w,record,{allowSimilar=false}={}){
    const next=validateWallet(jsonCopy(w));
    const r=jsonCopy(record,true);
    if(r.kind!=='receipt')throw Error('Solo se añaden nuevos resguardos');
    validateWallet({...empty(),records:[r]});
    const sameId=next.records.find(x=>x.id===r.id);
    if(sameId){
      if(canonical(sameId)===canonical(r))return {status:'already_saved',wallet:next,matches:[r.id]};
      throw Error('Identificador ya utilizado');
    }
    const matches=next.records.filter(x=>x.kind==='receipt'&&fingerprint(x)===fingerprint(r)).map(x=>x.id);
    if(matches.length&&!allowSimilar)return {status:'review_duplicate',wallet:next,matches};
    next.records.push(r);
    return {status:'added',wallet:next,matches};
  }
  function replace(w,id,record){
    const next=validateWallet(jsonCopy(w)),i=next.records.findIndex(x=>x.id===id);
    if(i<0||next.records[i].kind!=='receipt'||record.kind!=='receipt'||record.id!==id||record.createdAt!==next.records[i].createdAt)throw Error('Edición no compatible');
    next.records[i]=jsonCopy(record,true);
    return validateWallet(next);
  }
  function remove(w,id){
    const next=validateWallet(jsonCopy(w));
    if(!next.records.some(x=>x.id===id&&x.kind==='receipt'))throw Error('No eliminar registros anteriores en esta fase');
    return {...next,records:next.records.filter(x=>x.id!==id)};
  }

  // Import is an additive operation. Stable IDs identify modern receipts; equal
  // selections alone never identify the same physical ticket.
  function merge(w,incoming,{legacySnapshot=false}={}){
    const next=validateWallet(jsonCopy(w)),source=validateWallet(jsonCopy(incoming));
    const byId=new Map(next.records.map(x=>[x.id,x]));
    let added=0,unchanged=0,legacyAdded=0;
    const conflicts=[],available=new Map();
    if(legacySnapshot){
      if(source.records.some(x=>x.kind!=='legacy'))throw Error('Copia anterior incompatible');
      // Old backups have no global snapshot IDs: match exact original records
      // one-to-one, preserving repetitions within a backup.
      for(const x of next.records)if(x.kind==='legacy'){
        const k=canonical(x.original);available.set(k,(available.get(k)||0)+1);
      }
    }
    let seq=0;
    for(const x of source.records){
      if(legacySnapshot){
        const k=canonical(x.original),count=available.get(k)||0;
        if(count){available.set(k,count-1);unchanged++;continue;}
        let id;do{id='legacy-import:'+(++seq);}while(byId.has(id));
        const copy={...x,id};next.records.push(copy);byId.set(id,copy);added++;legacyAdded++;continue;
      }
      const old=byId.get(x.id);
      if(old){
        if(canonical(old)===canonical(x)){unchanged++;continue;}
        conflicts.push(x.id);continue;
      }
      next.records.push(x);byId.set(x.id,x);added++;if(x.kind==='legacy')legacyAdded++;
    }
    if(conflicts.length)return {status:'conflict',conflictCount:conflicts.length,added:0,unchanged,legacyAdded:0};
    validateWallet(next);
    return {status:added?'merged':'unchanged',wallet:next,added,unchanged,legacyAdded,conflictCount:0};
  }
  function read(storage){
    let raw;
    try{raw=storage.getItem(KEY);}catch{throw Error('El almacenamiento local no está disponible. No se ha modificado la cartera.');}
    try{return {raw,wallet:raw===null?empty():validateWallet(jsonCopy(JSON.parse(raw))) };}
    catch{throw Error('La cartera guardada contiene datos incompatibles. Se conservan sin modificar; no se ha creado una cartera vacía.');}
  }
  function write(storage,expectedRaw,wallet){
    const text=JSON.stringify(validateWallet(jsonCopy(wallet)));
    let actual;
    try{actual=storage.getItem(KEY);}catch{throw Error('No se puede acceder al almacenamiento local.');}
    if(actual!==expectedRaw)throw Error('La cartera cambió; vuelve a leerla');
    try{storage.setItem(KEY,text);}catch{throw Error('No se ha podido escribir en el almacenamiento local. Comprueba el espacio disponible y los permisos del navegador.');}
    // A successful setItem call alone is not proof of persistence.
    // In particular, never report a successful recovery if the browser
    // returns no data or a different snapshot immediately afterwards.
    let verified;
    try{verified=storage.getItem(KEY);}catch{throw Error('No se pudo verificar el guardado. Conserva tu copia de seguridad.');}
    if(verified!==text)throw Error('No se pudo verificar el guardado de los boletos. No borres los datos ni la copia original.');
    return {raw:text,wallet:JSON.parse(text)};
  }
  return Object.freeze({KEY,LEGACY_KEY,empty,makeReceipt,fromLegacyBackup,append,replace,remove,merge,read,write});
}
const api=createWalletAPI();
if(typeof module==='object'&&module.exports)module.exports=api;
else globalThis.LotoScanIntegrationWallet=api;
