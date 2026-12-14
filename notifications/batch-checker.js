'use strict';
function createBatchChecker({wallet,createPrizeEngine,createWalletService,policy},snapshot){
 // Caller must authenticate and verify publication before constructing this checker.
 const engine=createPrizeEngine({...snapshot,strictHorseEvidence:true}),service=createWalletService(wallet,engine);
 function check(records){
  if(!Array.isArray(records)||records.length>100)throw Error('Invalid batch size');
  const ids=new Set();
  for(const record of records){
   if(typeof record?.id!=='string'||!record.id||record.id.length>128||ids.has(record.id))throw Error('Invalid or duplicate record ID');
   ids.add(record.id);
  }
  return records.map(record=>{
   let state=null;
   try{
    if(record.kind==='receipt'&&record.schemaVersion===1&&engine.validate(record.receipt).ready){
     state=policy.classifyCheck(service.checkRecord(record),engine.dates(record.receipt));
    }
   }catch{}
   return {id:record.id,state};
  });
 }
 return Object.freeze({check});
}
module.exports={createBatchChecker};
