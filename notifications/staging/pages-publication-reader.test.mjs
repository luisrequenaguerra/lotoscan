import {createPagesPublicationReader,samePublicationBytes} from './pages-publication-reader.mjs';
async function runTests(createReader,encode,decode){
 const release='a'.repeat(40),other='b'.repeat(40),path='resultados/selae-interfaz.json',supp='resultados/hipica-complementaria.json',repo='luisrequenaguerra/lotoscan';
 const valid={id:123,path:'dynamic/pages/pages-build-deployment',event:'dynamic',status:'completed',conclusion:'success',head_branch:'main',head_sha:release,repository:{full_name:repo},head_repository:{full_name:repo}};
 let passed=0;
 const check=(v)=>{if(!v)throw Error('assertion '+passed);passed++};
 async function rejects(f){let rejected=false;try{await f()}catch{rejected=true}check(rejected)}
 function fixture({runs=[valid],recentRuns=runs,raw='abc',live='abc',status=200,redirected=false,empty=false}={}){
  const calls=[];
  const fetcher=async(url,init)=>{
   calls.push({url,init});
   const isApi=url.startsWith('https://api.github.com/');
   const isRaw=url.startsWith('https://raw.githubusercontent.com/');
   const bytes=encode(isApi?JSON.stringify({workflow_runs:url.includes('head_sha=')?runs:recentRuns}):isRaw?raw:live);
   let pos=0;
   return {status:isApi?200:status,redirected:isApi?false:redirected,body:empty&&!isApi?null:{getReader:()=>({read:async()=>pos++===0?{done:false,value:bytes}:{done:true},cancel:async()=>{},releaseLock(){}})}};
  };
  return {calls,reader:createReader({release,fetcher,timeoutSignal:()=>({}),decodeJson:b=>JSON.parse(decode(b))})};
 }
 let f=fixture();
 check(decode(await f.reader.readPublishedArtifact(release,path,100))==='abc');
 check(decode(await f.reader.readPublishedArtifact(release,supp,100))==='abc');
 check(f.calls.length===5&&f.calls.filter(c=>c.url.startsWith('https://api.github.com/')).length===1);
 check(f.calls.every(c=>c.init.redirect==='manual'&&c.init.cache==='no-store'&&c.init.method==='GET'));
 check(f.calls[0].url.includes('head_sha='+release));
 check(f.calls.some(c=>c.url==='https://raw.githubusercontent.com/'+repo+'/'+release+'/'+path));
 check(f.calls.some(c=>c.url==='https://luisrequenaguerra.github.io/lotoscan/'+path));
 await rejects(()=>f.reader.readPublishedArtifact(other,path,100));
 await rejects(()=>f.reader.readPublishedArtifact(release,'https://evil.example/x',100));
 await rejects(()=>f.reader.readPublishedArtifact(release,'resultados/lnac/../manifest.json',100));
 await rejects(()=>f.reader.readPublishedArtifact(release,'resultados/lnac/123.json',100));
 await rejects(()=>f.reader.readPublishedArtifact(release,path,4194305));
 check(f.calls.length===5);
 for(const runs of [[],[{...valid,conclusion:'cancelled'}],[{...valid,head_sha:other}],[{...valid,head_branch:'feature/x'}],[{...valid,path:'other'}],[{...valid,head_repository:{full_name:'other/repo'}}]]){
  f=fixture({runs});await rejects(()=>f.reader.readPublishedArtifact(release,path,100));check(f.calls.length===(runs.length===0?2:1));
 }
 f=fixture({runs:[],recentRuns:[{...valid,head_sha:other},valid]});
 check(decode(await f.reader.readPublishedArtifact(release,path,100))==='abc');
 check(f.calls.length===4&&f.calls[1].url.endsWith('actions/runs?branch=main&per_page=10'));
 f=fixture({runs:[],recentRuns:[{...valid,conclusion:'cancelled'}]});await rejects(()=>f.reader.readPublishedArtifact(release,path,100));check(f.calls.length===2);
 for(const opts of [{live:'abd'},{live:'abcd'},{raw:'abcd',live:'abcd'},{raw:'',live:''},{status:302},{redirected:true},{empty:true}]){
  f=fixture(opts);await rejects(()=>f.reader.readPublishedArtifact(release,path,3));
 }
 f=fixture();check(decode(await f.reader.readPublishedArtifact(release,'resultados/lnac/1234567890.json',100))==='abc');
 f=fixture();check(decode(await f.reader.readPublishedArtifact(release,'resultados/lnac/extra82_2026-12-06.json',100))==='abc');
 await rejects(()=>f.reader.readPublishedArtifact(release,'resultados/lnac/extra999_2026-12-06.json',100));
 return passed;
}
console.log('Pages publication reader: '+await runTests(createPagesPublicationReader,s=>new TextEncoder().encode(s),b=>new TextDecoder().decode(b))+' checks');

import assert from 'node:assert/strict';
for(const size of [0,1,3,4,5,7,8,31,594820,594823]){
 const a=Uint8Array.from({length:size},(_,i)=>(i*31+7)%256);
 assert.equal(samePublicationBytes(a,a.slice()),true);
 for(const i of new Set([0,Math.floor(size/2),size-1]))if(i>=0&&i<size){
  const b=a.slice();b[i]^=1;assert.equal(samePublicationBytes(a,b),false);
 }
 const b=new Uint8Array(size+2);b.set(a,1);
 assert.equal(samePublicationBytes(a,b.subarray(1,1+size)),true);
 if(size){b[size]^=1;assert.equal(samePublicationBytes(a,b.subarray(1,1+size)),false);}
 assert.equal(samePublicationBytes(a,new Uint8Array(size+1)),false);
}
console.log('Exact word comparison: aligned, unaligned, tail and real-sized buffers passed');
