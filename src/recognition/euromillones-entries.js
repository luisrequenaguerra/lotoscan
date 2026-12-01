/* Adaptador de combinaciones ordinarias. No calcula premios ni certifica modalidades SELAE. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./receipt.js'):root.LotoScanReceipt);if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanEuromillonesEntries=api;})(typeof globalThis!=='undefined'?globalThis:this,function(receipt){
'use strict';
function combinations(values,k){const out=[];function visit(start,chosen){if(chosen.length===k){out.push(chosen);return;}for(let i=start;i<=values.length-(k-chosen.length);i++)visit(i+1,[...chosen,values[i]]);}visit(0,[]);return out;}
function expand(r){
 const v=receipt.validateReceipt(r);
 if(!v.ready)return {ready:false,errors:v.errors,missing:v.missing,entries:[],elMillon:null};
 const entries=[];
 for(const [index,s] of r.selections.entries()){
  const main=combinations([...s.main].sort((a,b)=>a-b),5),extra=combinations([...s.extra].sort((a,b)=>a-b),2);
  for(const numbers of main)for(const stars of extra)entries.push({selectionIndex:index,main:numbers.slice(),extra:stars.slice()});
 }
 if(entries.length!==v.combinationCount)return {ready:false,errors:['combinationCount'],missing:[],entries:[],elMillon:null};
 return {ready:true,errors:[],missing:[],entries,elMillon:r.complements.elMillon,drawDate:r.drawDate,drawCode:r.drawCode??null,amountCents:r.amountCents};
}
return Object.freeze({expand});
});
