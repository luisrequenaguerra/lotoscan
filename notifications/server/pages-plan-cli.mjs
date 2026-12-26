import {publicationArtifactLimit} from './publication-artifact-limits.mjs';
// Read-only dry run. Run in a full Git checkout with the two commits available.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createPublicationPlanner} from './publication-planner.mjs';
import {nationalArtifactPath,nationalArtifactIdentity} from './national-publication-path.mjs';
import {createPagesPublicationReader} from './pages-publication-reader.mjs';
import {createCiPublicationFetcher} from './ci-publication-fetcher.mjs';
import {createPublisherHandoff} from './publisher-handoff.mjs';
import {createPagesPlanBuilder} from './pages-plan-builder.mjs';
const cwd=fileURLToPath(new URL('../../',import.meta.url));
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const allowed=p=>publicationArtifactLimit(p)>0;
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
  const fetcher=createCiPublicationFetcher({fetcher:globalThis.fetch,token:process.env.GH_TOKEN,wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),report:message=>console.error(message)});
  const base=process.argv[2],target=process.argv[3];
  if(!sha(base)||!sha(target))throw Error('invalid git commit');
  const builder=makePagesPlanBuilder(fetcher);
  const handoff=createPublisherHandoff({getStatus:async()=>({ok:true,checkpoint:base,active:null}),buildPlan:builder.build});
  const result=await handoff.run(target);
  // No event contents, credentials, personal ticket data or writes.
  console.log(JSON.stringify({ok:true,from:base,to:target,events:result.events,blocked:result.blocked}));
 }catch(error){const allowed=new Set(['invalid git commit','invalid publication ancestry','publication read failed','publication exceeds bound','incomplete publication','deployment not verified','served artifact differs from deployment','publication conflicts require review','publication checkout mismatch','publication work exceeds production bound']);console.error('Publication dry run rejected: '+((allowed.has(error?.message)||/^publication (?:read failed: (?:github-api|github-raw|github-pages) HTTP (?:[1-5][0-9]{2}|unknown)(?: redirected| no-body)?|network failed: (?:github-api|github-raw|github-pages))$/.test(error?.message??''))?error.message:'unclassified validation failure'));process.exitCode=1}
}
