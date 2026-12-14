function createPublicationOrchestrator({queue,nowSeconds,randomToken,authenticateDraft,makeReconciler}){
 // Only internal callers. authenticateDraft must verify current publication
 // and freshly authenticated event; never use a client-supplied snapshot.
 async function tick(maxPages=1){
  if(!Number.isInteger(maxPages)||maxPages<1||maxPages>4)throw Error('invalid page budget');
  const out={pages:0,failed:0,stale:0,finished:0};
  for(let i=0;i<maxPages;i++){
   const active=await queue.active();if(active===null)break;
   if(await queue.finish(active)){out.finished++;continue}
   const job=await queue.claim(randomToken(),nowSeconds());if(!job)break;
   let phase='publication';
   try{
    const publication=await authenticateDraft(job.draft,job);
    if(publication?.id!==job.release+':'+job.draft.code+':'+job.draft.drawId)throw Error('wrong publication');
    if(!await queue.owns(job,nowSeconds())){out.stale++;continue}
    phase='reconciliation';
    const page=await makeReconciler(job).page(publication,job.cursor);
    if(page?.stats?.errors!==0)throw Error('reconciliation errors');
    phase='storage';
    if(await queue.progress(job,page,nowSeconds()))out.pages++;else out.stale++;
   }catch{
    if(await queue.fail(job,phase,nowSeconds()))out.failed++;else out.stale++;
   }
  }
  const active=await queue.active();if(active!==null&&await queue.finish(active))out.finished++;
  return out;
 }
 return Object.freeze({tick});
}
export {createPublicationOrchestrator};
