/* Puente experimental: reutiliza el motor oficial, sin duplicar categorías ni importes. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./euromillones-entries.js'):root.LotoScanEuromillonesEntries);if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanEuromillonesCheck=api;})(typeof globalThis!=='undefined'?globalThis:this,function(entries){
'use strict';
function check(receipt,officialCheck){
 const expanded=entries.expand(receipt);
 if(!expanded.ready)return {state:'pending',message:'Revisa los datos del resguardo antes de comprobarlo.',errors:expanded.errors,missing:expanded.missing};
 // El modelo actual conserva un único código: no certificar modalidades cuya cobertura de El Millón no se haya contrastado.
 if(receipt.modality!=='simple')return {state:'pending',message:'Modalidad avanzada pendiente de contraste con resguardos reales; no se atribuye premio ni ausencia de premio.'};
 if(typeof officialCheck!=='function')return {state:'pending',message:'Motor de premios no disponible.'};
 const t={game:'euromillones',date:expanded.drawDate,entries:expanded.entries.map(e=>e.main),entryStars:expanded.entries.map(e=>e.extra),extra:expanded.entries[0].extra,elMillon:expanded.elMillon,modality:'simple'};
 try{return officialCheck(t)||{state:'pending',message:'No hay resultados compatibles.'};}catch{return {state:'pending',message:'No se ha podido completar la comprobación.'};}
}
return Object.freeze({check});
});
