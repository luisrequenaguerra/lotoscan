// Synthetic valid race records for protocol tests; actual archive tested separately.
function horseFixture(day){
 const jornada=76,source='https://www.hipodromodelazarzuela.es/carreras/carrera/1/'+day.replace(/-/g,'');
 const final=Object.fromEntries([1,2,3,4,5].map(i=>[i,{status:'final',method:'race',source,confirmed:day,participants:[1,2,3],winners:[1],second:[2],withdrawn:[],order:[1,2,3],unclassified:[]}]));
 return {date:day,jornada,season:Number(day.slice(0,4)),sources:[{kind:'race_result',url:source,races:[1,2,3,4,5]}],withdrawals:[],final};
}
function horseRow(code,day){
 return {draw:{date:day,game_id:code,id_sorteo:code==='LOTU'?'1331003076':'1331008076',jornada:null,temporada:null},source:{provider:'SELAE',endpoint:'fechav3'},issues:code==='LOTU'?['lototurf_C_R_semantics_pending_validation']:[],result:code==='LOTU'?{numbers:[1,2,3,4,5,6],complementary:1,reintegro:2,raw_combination:'1 - 2 - 3 - 4 - 5 - 6 C(1) R(2)'}:{races:[1,1,1,1,1],second_fifth_race:2,raw_combination:'1 - 1 - 1 - 1 - 1 C(2)'},prizes:[{}]};
}
export {horseFixture,horseRow};
