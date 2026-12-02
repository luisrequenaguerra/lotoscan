/* Research only. SELAE Anexo B.IX, pp. 217–227 (18 Dec 2025).
 * Decode structure, not authenticity, purchase, or entitlement.
 * No IO; never return A/T/C identifiers, original QR or error excerpts. */
'use strict';
const PRODUCTS=Object.freeze({1:'primitiva',2:'bonoloto',3:'quiniela',4:'gordo',5:'loteria_nacional',6:'quinigol',7:'euromillones',8:'lototurf',9:'quintuple_plus',10:'loteria_nacional',14:'eurodreams'});
const MONTHS=Object.freeze({ENE:1,FEB:2,MAR:3,ABR:4,MAY:5,JUN:6,JUL:7,AGO:8,SEP:9,OCT:10,NOV:11,DIC:12,JAN:1,APR:4,AUG:8,DEC:12});
const fail=reason=>({status:'unsupported',reason});
function draw(s){
 const m=/^([0-9]{3})([0-9]{2})([A-Z]{3})([0-9]{2}):([1-9][0-9]{0,2})$/.exec(s);
 if(!m||!MONTHS[m[3]]||Number(m[1])===0)return null;
 const date='20'+m[4]+'-'+String(MONTHS[m[3]]).padStart(2,'0')+'-'+m[2],d=new Date(date+'T00:00:00Z');
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===date?{code:m[1],date,count:Number(m[5])}:null;
}
function numericBlock(value){
 const parts=value.split(':');if(parts.length>2||parts.some(p=>!/^(?:[0-9]{2})+$/.test(p)))return null;
 const lists=parts.map(p=>p.match(/../g).map(Number));
 return {main:lists[0],extra:lists[1]||[]};
}
function related(value){
 // Documented comma form only; retain independent draw identifiers.
 const m=/^([1-9][0-9]*)(\[[^\[\]]+\](?::\[[^\[\]]+\])*)$/.exec(value);
 if(!m)return null;
 const groups=[];
 for(const match of m[2].matchAll(/\[([^\[\]]+)\]/g)){
  const g=/^S=([^,]+),(.+)$/.exec(match[1]),d=g&&draw(g[1]);if(!d)return null;
  const ranges=[];
  for(const item of g[2].split(':')){
   // Historical example differs from today's format. Structural decoding only.
   const r=/^([A-Za-z0-9]{1,16})(?:-([A-Za-z0-9]{1,16}))?$/.exec(item);if(!r)return null;
   ranges.push({first:r[1],last:r[2]||r[1]});
  }
  groups.push({draw:d,ranges});
 }
 return {productId:m[1],groups};
}
function parse(raw){
 if(typeof raw!=='string'||raw.length<1||raw.length>5000||/[\x00-\x1f\x7f]/.test(raw))return fail('invalid_input');
 const fields=raw.split(';');if(fields.at(-1)==='')fields.pop();
 const tags=new Map(),blocks=new Map(),relations=[];
 for(const field of fields){
  if(field.startsWith('.')){
   for(const part of field.slice(1).split('.')){
    const m=/^([1-9][0-9]{0,2})=(.+)$/.exec(part);if(!m||blocks.has(Number(m[1])))return fail('invalid_block');
    blocks.set(Number(m[1]),m[2]);
   }
  }else{
   const m=/^([A-Z]+)=(.+)$/.exec(field);if(!m)return fail('invalid_field');
   const [,k,v]=m;
   if(k==='RI'){const r=related(v);if(!r)return fail('invalid_related');relations.push(r);continue;}
   if(!['P','S','W','A','T','C','R','J','N','F','SE','DF','EF','V','X','D','RW'].includes(k)||tags.has(k))return fail('unknown_or_duplicate_field');
   tags.set(k,v);
  }
 }
 const id=tags.get('P');if(!Object.hasOwn(PRODUCTS,id))return fail('unknown_product');
 const game=PRODUCTS[id],d=tags.has('S')?draw(tags.get('S')):null,w=tags.get('W');
 if(tags.has('S')&&!d||!['0','1','2'].includes(w))return fail('invalid_schedule');
 if(tags.has('A')&&tags.get('A').length>40||tags.has('T')&&tags.get('T').length>28)return fail('invalid_identifier');
 if(tags.has('RW')&&tags.get('RW')!=='SI')return fail('invalid_reprint');
 const base={game,productId:Number(id),draw:d,subscription:Number(w),reprinted:tags.has('RW'),related:relations,amountCents:null,receiptVerified:false};
 if(!d||!tags.has('A')||!tags.has('T')||tags.has('C'))return {...base,status:'identified',reason:'unverified_receipt_origin'};
 if(['3','6','9'].includes(id))return {...base,status:'identified',reason:'sports_adapter_pending'};
 if(['5','10'].includes(id)){
  if(blocks.size||relations.length||['R','J','EF','V','X','D'].some(k=>tags.has(k)))return fail('unexpected_fields');
  const n=tags.get('N'),f=tags.get('F'),se=tags.get('SE'),df=tags.get('DF');
  if(!/^[0-9]{1,5}$/.test(n??'')||!/^([1-9]|10)$/.test(f??''))return fail('invalid_national');
  if((se!==undefined&&!/^[1-9][0-9]{0,3}$/.test(se))||(df!==undefined&&!/^(?:[1-9]|10)(?:,(?:[1-9]|10))*$/.test(df)))return fail('invalid_national');
  const fractions=df?.split(',').map(Number)||null;
  if(fractions&&(new Set(fractions).size!==fractions.length||fractions.length!==Number(f)))return fail('invalid_fractions');
  return {...base,status:'structured',number:n.padStart(5,'0'),fractionCount:Number(f),series:se?Number(se):null,fractions};
 }
 if(['N','F','SE','DF','EF','V','X','D'].some(k=>tags.has(k)))return fail('unexpected_fields');
 if(!blocks.size||[...blocks.keys()].sort((a,b)=>a-b).some((n,i)=>n!==i+1))return fail('nonsequential_blocks');
 const selections=[];
 for(let i=1;i<=blocks.size;i++){
  const block=numericBlock(blocks.get(i));if(!block)return fail('invalid_numeric_block');
  selections.push(block);
 }
 const refund=tags.get('R'),joker=tags.get('J');
 if(refund!==undefined&&!/^[0-9]$/.test(refund))return fail('invalid_refund');
 if(joker!==undefined&&joker!=='NO'&&!/^[0-9]+$/.test(joker))return fail('invalid_joker');
 return {...base,status:'structured',selections,complements:{reintegro:refund===undefined?null:Number(refund),joker:joker===undefined?null:joker}};
}
module.exports=Object.freeze({parse,PRODUCTS});
