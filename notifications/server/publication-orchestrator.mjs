function createPublicationOrchestrator({queue,nowSeconds,randomToken,authenticateDraft,makeReconciler,trace=()=>{}}){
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
    let started=Date.now();
    const publication=await authenticateDraft(job.draft,job);
    trace('artifact_authentication',started,{release:job.release,draw:job.draw_key});
    if(publication?.id!==job.release+':'+job.draft.code+':'+job.draft.drawId)throw Error('wrong publication');
    if(!await queue.owns(job,nowSeconds())){out.stale++;continue}
    phase='reconciliation';
    started=Date.now();
    const page=await makeReconciler(job).page(publication,job.cursor);
    trace('reconciliation',started,{release:job.release,draw:job.draw_key,examined:page?.stats?.examined??0,queued:page?.stats?.queued??0,errors:page?.stats?.errors??0});
    if(page?.stats?.errors!==0)throw Error('reconciliation errors');
    phase='storage';
    started=Date.now();
    if(await queue.progress(job,page,nowSeconds()))out.pages++;else out.stale++;
    trace('checkpoint_progress',started,{release:job.release,draw:job.draw_key});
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
