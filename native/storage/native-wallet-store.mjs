/* Native wallet persistence prototype. Inject Capacitor Filesystem and the
 * existing wallet validator; no WebView localStorage or network fallback. */
const slots=['lotoscan-wallet-a.json','lotoscan-wallet-b.json'];
const format='lotoscan-native-wallet-slot',maxLength=10000000;
const missing='OS-PLUG-FILE-0008';
const opts=path=>({path,directory:'LIBRARY',encoding:'utf8'});
const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');
export function createNativeWalletStore(filesystem,W){
 let active=null,loaded=false,blocked=false,writing=false;
 function validate(raw){
  if(typeof raw!=='string'||raw.length>maxLength)throw Error('Cartera demasiado grande o incompatible.');
  return W.read({getItem:key=>{if(key!==W.KEY)throw Error('Clave incorrecta');return raw;}}).wallet;
 }
 async function encode(raw,revision){
  validate(raw);
  return JSON.stringify({format,version:1,revision,raw,sha256:await digest(JSON.stringify([revision,raw]))});
 }
 async function readSlot(index){
  let data;
  try{({data}=await filesystem.readFile(opts(slots[index])));}
  catch(e){if(e?.code===missing)return {status:'missing',index};throw Error('No se puede acceder a la cartera nativa. No se ha modificado.');}
  try{
   if(typeof data!=='string'||data.length>maxLength*6+1024)throw Error('Tamaño');
   const row=JSON.parse(data);
   if(row.format!==format||row.version!==1||!Number.isSafeInteger(row.revision)||row.revision<1||typeof row.raw!=='string'||row.sha256!==await digest(JSON.stringify([row.revision,row.raw])))throw Error('Integridad');
   validate(row.raw);
   return {status:'valid',index,revision:row.revision,raw:row.raw};
  }catch{return {status:'damaged',index};}
 }
 async function open(){
  if(writing)throw Error('Guardado en curso.');
  loaded=false;active=null;blocked=true;
  const rows=await Promise.all(slots.map((_,i)=>readSlot(i)));
  const valid=rows.filter(x=>x.status==='valid').sort((a,b)=>b.revision-a.revision);
  if(!valid.length&&rows.some(x=>x.status!=='missing'))throw Error('No se ha podido recuperar la cartera. Se conservan ambos archivos.');
  if(valid.length===2&&valid[0].revision-valid[1].revision!==1)throw Error('Versiones de cartera incompatibles. Se conservan ambos archivos.');
  active=valid[0]??null;
  // A damaged slot can be a torn newer save. Do not silently roll back
  // and continue writing. Allow read/export of the surviving version only.
  blocked=rows.some(x=>x.status==='damaged')||
    (valid.length===1&&active.revision!==1);
  loaded=true;
  return {raw:active?.raw??null,wallet:active?validate(active.raw):W.empty(),status:blocked?'recovery_readonly':active?'ready':'empty',revision:active?.revision??0};
 }
 // Write through the existing wallet validator using an isolated in-memory
 // Storage adapter. Never modify the currently valid on-disk slot.
 async function save(expectedRaw,wallet){
  if(!loaded||blocked||writing)throw Error('La cartera no está disponible para escribir. Conserva una copia.');
  if((active?.raw??null)!==expectedRaw)throw Error('La cartera cambió. Vuelve a abrirla.');
  writing=true;
  try{
   let raw=expectedRaw;
   const checked=W.write({getItem:()=>raw,setItem:(key,value)=>{raw=value;}},expectedRaw,wallet);
   const revision=(active?.revision??0)+1;
   if(!Number.isSafeInteger(revision))throw Error('Versión de cartera agotada.');
   const index=active?1-active.index:0;
   const envelope=await encode(checked.raw,revision);
   try{
    await filesystem.writeFile({...opts(slots[index]),data:envelope});
    const verified=await readSlot(index);
    if(verified.status!=='valid'||verified.raw!==checked.raw||verified.revision!==revision)throw Error('Verificación');
    active=verified;
    return {raw:active.raw,wallet:checked.wallet,revision};
   }catch{
    // An I/O error may have occurred after the write succeeded. Do not
    // allow another write until reopening and inspecting the disk state.
    blocked=true;
    throw Error('No se pudo confirmar el guardado nativo. Vuelve a abrir LotoScan y conserva tu copia.');
   }
  }finally{writing=false;}
 }
 return Object.freeze({open,save});
}
