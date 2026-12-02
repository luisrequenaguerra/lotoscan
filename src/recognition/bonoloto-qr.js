/* Experimental. Estructura observada en una sola muestra de Bonoloto. No autentica ni conserva identificadores. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.LotoScanBonolotoQR=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
function parse(raw){
 const fail=reason=>({status:'unsupported',reason,receipt:null});
 if(typeof raw!=='string'||raw.length===0||raw.length>5000||/[\x00-\x1f\x7f]/.test(raw))return fail('invalid_payload');
 const fields=raw.split(';');if(fields[fields.length-1]==='')fields.pop();
 const take=prefix=>fields.filter(f=>f.startsWith(prefix));
 // Certify only the exact structural family observed: two ordinary rows, one draw.
 if(fields.length!==7||['A=','P=','S=','W=','.','T=','R='].some(p=>take(p).length!==1))return fail('unsupported_structure');
 if(!/^A=\d+$/.test(take('A=')[0])||take('P=')[0]!=='P=2'||take('W=')[0]!=='W=0'||!/^T=\d+-\d+$/.test(take('T=')[0]))return fail('unsupported_fields');
 const bets=take('.')[0].match(/^\.1=(\d{12})\.2=(\d{12})$/);
 const draw=take('S=')[0].match(/^S=(\d{3})(\d{2})([A-Z]{3})(\d{2}):1$/);
 const refund=take('R=')[0].match(/^R=(\d)$/);
 if(!bets||!draw||!refund)return fail('unsupported_fields');
 const months=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
 const month=months.indexOf(draw[3])+1;if(!month)return fail('invalid_date');
 const drawDate='20'+draw[4]+'-'+String(month).padStart(2,'0')+'-'+draw[2];
 const date=new Date(drawDate+'T00:00:00Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==drawDate||Number(draw[1])===0)return fail('invalid_date');
 const selections=bets.slice(1).map(s=>({main:s.match(/\d{2}/g).map(Number),extra:[]}));
 if(selections.some(s=>s.main.length!==6||new Set(s.main).size!==6||s.main.some(n=>n<1||n>49)))return fail('invalid_selection');
 const receipt={game:'bonoloto',drawDate,drawCode:draw[1],modality:'several',selections,amountCents:null,complements:{reintegro:Number(refund[1])},evidence:{}};
 for(const f of ['game','drawDate','drawCode','modality','selections','complements.reintegro'])receipt.evidence[f]={source:'QR',state:'recognized'};
 return {status:'review',receipt};
}
return Object.freeze({parse});
});
