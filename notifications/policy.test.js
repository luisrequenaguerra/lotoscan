'use strict';
const api=require('./policy.js');
function runPolicyTests(api){
 const d='2026-12-12',e='2026-12-13', dates=[d], both=[d,e];
 const lost={state:'lost',prize:0},won={state:'won',prize:2},unpaid={state:'matched_unpaid',prize:0};
 const tests=[
 ['lost',()=>api.classifyCheck(lost,dates),'lost'],
 ['won',()=>api.classifyCheck(won,dates),'won'],
 ['unpaid',()=>api.classifyCheck(unpaid,dates),'matched_unpaid'],
 ['periodic',()=>api.classifyCheck({state:'won',prize:0,periodic:[{monthly:2000,months:60}]},dates),'won'],
 ['pending',()=>api.classifyCheck({state:'pending',prize:0},dates),null],
 ['review',()=>api.classifyCheck({state:'review',prize:0},dates),null],
 ['joker',()=>api.classifyCheck({...won,jokerPending:true},dates),null],
 ['partial',()=>api.classifyCheck({...won,partialTotal:true},dates),null],
 ['main pending',()=>api.classifyCheck({...won,mainPending:true},dates),null],
 ['missing prize',()=>api.classifyCheck({state:'won'},dates),null],
 ['bad amount',()=>api.classifyCheck({...won,prize:0.001},dates),null],
 ['negative',()=>api.classifyCheck({...won,prize:-1},dates),null],
 ['zero won',()=>api.classifyCheck({...won,prize:0},dates),null],
 ['lost with cash',()=>api.classifyCheck({...lost,prize:1},dates),null],
 ['invalid periodic',()=>api.classifyCheck({...won,periodic:[{monthly:0,months:1}]},dates),null],
 ['missing dates',()=>api.classifyCheck(lost,[]),null],
 ['duplicate expected date',()=>api.classifyCheck(lost,[d,d]),null],
 ['multi without days',()=>api.classifyCheck(won,both),null],
 ['complete pass',()=>api.classifyCheck({...won,days:[{...won,date:d},{...lost,date:e}]},both),'won'],
 ['partial pass',()=>api.classifyCheck({...won,days:[{...won,date:d},{state:'pending',date:e}]},both),null],
 ['duplicate pass date',()=>api.classifyCheck({...won,days:[{...won,date:d},{...lost,date:d}]},both),null],
 ['inconsistent pass sum',()=>api.classifyCheck({...won,prize:3,days:[{...won,date:d},{...lost,date:e}]},both),null],
 ['inconsistent pass state',()=>api.classifyCheck({...lost,days:[{...won,date:d},{...lost,date:e}]},both),null],
 ['single notice',()=>api.notificationText(1).body,'Tienes un boleto comprobado. Abre LotoScan para ver el resultado.'],
 ['group notice',()=>api.notificationText(3).body,'Tienes 3 boletos comprobados. Abre LotoScan para ver los resultados.'],
 ['invalid count',()=>{try{api.notificationText(0);return false;}catch{return true;}},true]
 ];
 for(const [name,fn,expected] of tests){const actual=fn();if(actual!==expected)throw new Error(`${name}: ${actual} != ${expected}`);}
 return tests.length;
}
console.log('Notification policy tests passed: '+runPolicyTests(api));
