// Read-only candidate observation. Never signs a production request.
const repo='luisrequenaguerra/lotoscan';
const sources=new Map([["LotoScan - Sondeo nocturno V2",".github/workflows/sondeo-nocturno-selectivo.yml"],["LotoScan - Resultados deportivos V2",".github/workflows/resultados-deportivos-v2.yml"],["Actualizar LNAC ordinaria",".github/workflows/actualizar-lnac-ordinaria.yml"],["Publicar LNAC extraordinarios certificados",".github/workflows/publicar-lnac-extraordinarios.yml"],["Actualizar LNAC Navidad",".github/workflows/actualizar-lnac-navidad.yml"],["LotoScan - Evidencia hipica complementaria",".github/workflows/evidencia-hipica.yml"]]);
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const own=r=>r?.repository?.full_name===repo&&r?.head_repository?.full_name===repo&&r?.head_branch==='main'&&r.status==='completed'&&r.conclusion==='success'&&sha(r.head_sha)&&Number.isSafeInteger(r.id)&&r.id>0;
const time=s=>typeof s==='string'&&Number.isFinite(Date.parse(s));
const source=r=>own(r)&&sources.get(r.name)===r.path&&['workflow_dispatch','schedule','workflow_run','push'].includes(r.event)&&time(r.updated_at);
const pages=r=>own(r)&&r.path==='dynamic/pages/pages-build-deployment'&&r.event==='dynamic'&&time(r.updated_at);
const relevant=p=>['resultados/selae-interfaz.json','resultados/hipica-complementaria.json'].includes(p)||/^resultados\/lnac\/[^/]+\.json$/.test(p);
const compare=(read,a,b)=>read('/compare/'+a+'...'+b);
async function observeSource({run,read,wait,clock=()=>Date.now(),attempts=6}){
 if(!source(run))return {state:'ignored'};
 if(!Number.isInteger(attempts)||attempts<1||attempts>6)throw Error('observation budget');
 const now=clock();
 if(Date.parse(run.updated_at)>now+60000||now-Date.parse(run.updated_at)>300000)return {state:'stale_source'};
 const ref=await read('/git/ref/heads/main'),target=ref?.object?.sha;
 if(!sha(target))return {state:'review'};
 if(target===run.head_sha)return {state:'unchanged'};
 const d=await compare(read,run.head_sha,target);
 if(d?.status!=='ahead'||!Array.isArray(d.files)||d.files.length>=300)return {state:'review'};
 if(!d.files.some(f=>relevant(f.filename)||relevant(f.previous_filename)))return {state:'unchanged_results'};
 for(let i=0;i<attempts;i++){
  const r=await read('/actions/runs?branch=main&event=dynamic&status=success&per_page=10');
  if(!Array.isArray(r?.workflow_runs)||r.workflow_runs.length>10)return {state:'review'};
  const p=r.workflow_runs.find(pages);
  if(p){
   let includes=p.head_sha===target;
   if(!includes){const ancestry=await compare(read,target,p.head_sha);includes=ancestry?.status==='ahead';}
   if(includes)return {state:'candidate',sourceRunId:run.id,sourceCompletedAt:run.updated_at,release:p.head_sha,pagesRunId:p.id,pagesCompletedAt:p.updated_at,observedAt:new Date(clock()).toISOString(),pagesToObservationMs:Math.max(0,clock()-Date.parse(p.updated_at)),attempts:i+1};
  }
  if(i+1<attempts)await wait(10000);
 }
 return {state:'awaiting_pages',attempts};
}
export {observeSource,source,pages};
