import {readFileSync} from 'node:fs';
import {observeSource} from './publication-source-observer.mjs';
const repo='luisrequenaguerra/lotoscan';
try{
 if(process.env.LOTOSCAN_PRODUCTION_PUBLISHER_EVENT!=='probe'||process.env.GITHUB_EVENT_NAME!=='workflow_run'||process.env.GITHUB_REPOSITORY!==repo)throw Error('probe disabled');
 const run=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')).workflow_run;
 const token=process.env.GH_TOKEN;
 if(!token)throw Error('missing read token');
 let calls=0;
 const read=async path=>{
  if(++calls>14)throw Error('read budget exceeded');
  const r=await fetch('https://api.github.com/repos/'+repo+path,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(5000),headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'LotoScan-source-publication-probe','X-GitHub-Api-Version':'2022-11-28'}});
  if(r.status!==200||r.redirected)throw Error('observation HTTP');
  const bytes=await r.text();if(bytes.length>8000000)throw Error('observation response budget');return JSON.parse(bytes);
 };
 const result=await observeSource({run,read,wait:ms=>new Promise(r=>setTimeout(r,ms))});
 console.log(JSON.stringify({marker:'SOURCE_PUBLICATION_PROBE',...result,apiReads:calls}));
}catch{console.log(JSON.stringify({marker:'SOURCE_PUBLICATION_PROBE',state:'unavailable'}));process.exitCode=1;}
