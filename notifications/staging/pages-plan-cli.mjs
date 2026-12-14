// Read-only dry run. Run in a full Git checkout with the two commits available.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createPublicationPlanner} from './publication-planner.mjs';
import {nationalArtifactPath,nationalArtifactIdentity} from './national-publication-path.mjs';
import {createPagesPublicationReader} from './pages-publication-reader.mjs';
import {createPagesPlanBuilder} from './pages-plan-builder.mjs';
const cwd=fileURLToPath(new URL('../../',import.meta.url));
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const allowed=p=>p==='resultados/selae-interfaz.json'||p==='resultados/hipica-complementaria.json'||p==='resultados/lnac/manifest.json'||/^resultados\/lnac\/(?:\d{10}|extra(?:82|101|105|108|112|113|114)_\d{4}-\d{2}-\d{2})\.json$/.test(p);
const git=args=>execFileSync('git',args,{cwd,maxBuffer:4194304+1024,timeout:15000,stdio:['ignore','pipe','pipe']});
function commit(s){if(!sha(s)||git(['cat-file','-t',s]).toString().trim()!=='commit')throw Error('invalid git commit');}
const hashBytes=async b=>createHash('sha256').update(b).digest('hex');
const decodeJson=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
function makePagesPlanBuilder(fetcher=globalThis.fetch){
 const planner=createPublicationPlanner({hashBytes,decodeJson,encodeText:s=>new TextEncoder().encode(s),nationalArtifactPath,nationalArtifactIdentity});
 return createPagesPlanBuilder({planner,hashBytes,decodeJson,nationalArtifactPath,
  makeReader:release=>createPagesPublicationReader({release,fetcher}),
  isAncestor:async(from,to)=>{commit(from);commit(to);try{git(['merge-base','--is-ancestor',from,to]);return true}catch{return false}},
  readCommitArtifact:async(release,path)=>{if(!sha(release)||!allowed(path))throw Error('invalid git artifact');return new Uint8Array(git(['show',release+':'+path]))}
 });
}
export {makePagesPlanBuilder};
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  if(process.argv.length!==4)throw Error('usage');
  const plan=await makePagesPlanBuilder().build(process.argv[2],process.argv[3]);
  // No event contents, credentials, personal ticket data or writes.
  console.log(JSON.stringify({ok:true,from:plan.from,to:plan.to,events:plan.events.length,blocked:plan.blocked.length}));
 }catch{console.error('Publication dry run rejected. Check commit history, deployment and served artifacts.');process.exitCode=1}
}
