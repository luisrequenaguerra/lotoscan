/* Estado del formulario de Euromillones, aislado de producción. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./receipt.js'):root.LotoScanReceipt);if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanEuromillonesForm=api;})(typeof globalThis!=='undefined'?globalThis:this,function(receipt){
'use strict';
const blank=()=>({main:[],extra:[]});
function create(){return {modality:'simple',selections:[blank()]};}
function add(state){if(state.modality==='multiple'||state.selections.length>=20)return state;return {modality:'several',selections:[...state.selections,blank()]};}
function remove(state,index){if(!Number.isInteger(index)||index<0||index>=state.selections.length||state.selections.length===1)return state;const selections=state.selections.filter((_,i)=>i!==index);return {modality:selections.length===1?'simple':'several',selections};}
function mode(state,target){if(target===state.modality)return state;if(target==='multiple'&&state.selections.length===1)return {...state,modality:target};if(target==='simple'&&state.selections.length===1&&state.selections[0].main.length<=5&&state.selections[0].extra.length<=2)return {...state,modality:target};return state;}
function toggle(state,index,field,n){
 if(!['main','extra'].includes(field)||!Number.isInteger(index)||!state.selections[index]||!Number.isInteger(n)||n<1||n>(field==='main'?50:12))return state;
 const old=state.selections[index][field],limit=field==='main'?(state.modality==='multiple'?10:5):(state.modality==='multiple'?5:2);
 if(!old.includes(n)&&old.length>=limit)return state;
 const values=(old.includes(n)?old.filter(x=>x!==n):[...old,n]).sort((a,b)=>a-b);
 return {...state,selections:state.selections.map((s,i)=>i===index?{...s,[field]:values}:s)};
}
function amount(text){if(typeof text!=='string')return NaN;const v=text.trim();if(!v)return null;if(!/^\d+(?:[.,]\d{1,2})?$/.test(v))return NaN;const [whole,fraction='']=v.split(/[.,]/);const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));return Number.isSafeInteger(cents)?cents:NaN;}
function draft(state,fields){
 const r={game:'euromillones',drawDate:fields.date,drawCode:null,modality:state.modality,selections:state.selections.map(s=>({main:s.main.slice(),extra:s.extra.slice()})),amountCents:amount(fields.price),complements:{elMillon:typeof fields.million==='string'?fields.million.trim().toUpperCase()||null:null},evidence:{}};
 const keys=['game','drawDate','modality','selections','complements.elMillon','amountCents'];
 for(const key of keys)r.evidence[key]={source:'manual',state:fields.confirmed===true?'confirmed':'recognized'};
 return {receipt:r,validation:receipt.validateReceipt(r)};
}
return Object.freeze({create,add,remove,mode,toggle,amount,draft});
});
