/* Interpretación QR conservadora de Euromillones. No conserva el payload ni infiere importes. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./receipt.js'):root.LotoScanReceipt);if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanEuromillonesQR=api;})(typeof globalThis!=='undefined'?globalThis:this,function(model){
'use strict';
const months=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
const fail=reason=>({status:'unsupported',reason,receipt:null});
function parse(raw){
 if(typeof raw!=='string'||raw.length===0||raw.length>5000||/[\x00-\x1f\x7f]/.test(raw))return fail('invalid_payload');
 const fields=raw.split(';');
 // Count all selection fields, even malformed ones: never interpret a partial multi-bet receipt as simple.
 const bets=fields.filter(f=>f.startsWith('.'));
 const draws=fields.filter(f=>f.startsWith('S='));
 const markers=fields.filter(f=>f.startsWith('A='));
 const complements=fields.filter(f=>f.startsWith('RI='));
 if(bets.length!==1||draws.length!==1||markers.length!==1||complements.length!==1)return fail('unsupported_structure');
 const bet=bets[0].match(/^\.1=(\d{10}):(\d{4})$/);
 const draw=draws[0].match(/^S=(\d{3})(\d{2})([A-Z]{3})(\d{2}):1$/);
 const million=complements[0].match(/^RI=\d+\[S=[^\[\],;]+,([A-Z]{3}\d{5})\]$/);
 if(!bet||!draw||!million||!/^A=\d+$/.test(markers[0]))return fail('unsupported_fields');
 const month=months.indexOf(draw[3])+1;if(!month)return fail('invalid_date');
 const drawDate='20'+draw[4]+'-'+String(month).padStart(2,'0')+'-'+draw[2];
 const split=v=>v.match(/\d{2}/g).map(Number);
 const receipt={game:'euromillones',drawDate,drawCode:draw[1],modality:'simple',selections:[{main:split(bet[1]),extra:split(bet[2])}],amountCents:null,complements:{elMillon:million[1]},evidence:{}};
 for(const f of ['game','drawDate','drawCode','modality','selections','complements.elMillon'])receipt.evidence[f]={source:'QR',state:'recognized'};
 const validation=model.validateReceipt(receipt);
 if(!validation.ok)return fail('invalid_receipt');
 return {status:'review',receipt,validation};
}
return Object.freeze({parse});
});
