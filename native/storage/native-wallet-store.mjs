/* Native wallet persistence prototype. Inject Capacitor Filesystem and the
 * existing wallet validator; no WebView localStorage or network fallback. */
const slots=['lotoscan-wallet-a.json','lotoscan-wallet-b.json'];
const format='lotoscan-native-wallet-slot',maxLength=10000000;
const missing='OS-PLUG-FILE-0008';
const opts=path=>({path,directory:'LIBRARY_NO_CLOUD',encoding:'utf8'});
// Standard SHA-256 fallback for native custom schemes that lack Web Crypto.
function sha256Bytes(bytes){
 const K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
 const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
 const data=new Uint8Array(Math.ceil((bytes.length+9)/64)*64);data.set(bytes);data[bytes.length]=128;
 const v=new DataView(data.buffer);v.setUint32(data.length-8,Math.floor(bytes.length/0x20000000));v.setUint32(data.length-4,(bytes.length*8)>>>0);
 const w=new Uint32Array(64),r=(x,n)=>(x>>>n)|(x<<(32-n));
 for(let p=0;p<data.length;p+=64){
  for(let i=0;i<16;i++)w[i]=v.getUint32(p+i*4);
  for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=(w[i-16]+(r(a,7)^r(a,18)^(a>>>3))+w[i-7]+(r(b,17)^r(b,19)^(b>>>10)))>>>0;}
  let [a,b,c,d,e,f,g,j]=h;
  for(let i=0;i<64;i++){const t1=(j+(r(e,6)^r(e,11)^r(e,25))+((e&f)^(~e&g))+K[i]+w[i])>>>0,t2=((r(a,2)^r(a,13)^r(a,22))+((a&b)^(a&c)^(b&c)))>>>0;j=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
  [a,b,c,d,e,f,g,j].forEach((x,i)=>h[i]=(h[i]+x)>>>0);
 }
 return h.map(x=>x.toString(16).padStart(8,'0')).join('');
}
export async function digest(text,subtle=globalThis.crypto?.subtle){
 const bytes=new TextEncoder().encode(text);
 if(subtle)return Array.from(new Uint8Array(await subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 return sha256Bytes(bytes);
}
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
