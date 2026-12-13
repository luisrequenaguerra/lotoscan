'use strict';
function createNotificationPolicy(){
  'use strict';
  const finalStates=new Set(['won','lost','matched_unpaid']);
  const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  function cents(n){
    if(typeof n!=='number'||!Number.isFinite(n)||n<0)return null;
    const c=Math.round(n*100);
    return Number.isSafeInteger(c)&&Math.abs(n*100-c)<0.00001?c:null;
  }
  function periodicCount(value){
    if(value===undefined)return 0;
    if(!Array.isArray(value)||!value.every(p=>isObject(p)&&cents(p.monthly)>0&&Number.isSafeInteger(p.months)&&p.months>0))return null;
    return value.length;
  }
  // Accept only output from the trusted, identity-checked LotoScan engine.
  // This is a conservative presentation gate, not a result validator.
  function classifyCheck(result,expectedDates){
    if(!isObject(result)||!finalStates.has(result.state)||result.partialTotal||result.jokerPending||result.mainPending)return null;
    const cash=cents(result.prize),periodic=periodicCount(result.periodic);
    if(cash===null||periodic===null)return null;
    if(!Array.isArray(expectedDates)||!expectedDates.length||new Set(expectedDates).size!==expectedDates.length||!expectedDates.every(d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)))return null;
    if(result.days!==undefined){
      if(!Array.isArray(result.days)||result.days.length!==expectedDates.length)return null;
      const actual=new Set(result.days.map(d=>d?.date));
      if(actual.size!==expectedDates.length||!expectedDates.every(d=>actual.has(d)))return null;
      const states=result.days.map(d=>isObject(d)&&d.days===undefined?classifyCheck(d,[d.date]):null);
      if(states.includes(null))return null;
      const overall=states.includes('won')?'won':states.includes('matched_unpaid')?'matched_unpaid':'lost';
      if(overall!==result.state||result.days.reduce((sum,d)=>sum+cents(d.prize),0)!==cash)return null;
    }else if(expectedDates.length!==1)return null;
    if(result.state==='won'?(cash===0&&periodic===0):(cash!==0||periodic!==0))return null;
    return result.state;
  }
  function notificationText(count){
    if(!Number.isSafeInteger(count)||count<1)throw new TypeError('Invalid notification count');
    return Object.freeze({title:'LotoScan',body:count===1?'Tienes un boleto comprobado. Abre LotoScan para ver el resultado.':`Tienes ${count} boletos comprobados. Abre LotoScan para ver los resultados.`});
  }
  return Object.freeze({classifyCheck,notificationText});
}
const api=createNotificationPolicy();
if(typeof module==='object'&&module.exports)module.exports=api;
else globalThis.LotoScanNotificationPolicy=api;
