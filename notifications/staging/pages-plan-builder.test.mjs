import {createPagesPlanBuilder} from './pages-plan-builder.mjs';
async function runTests(create){
 let n=0;const check=x=>{if(!x)throw Error('builder assertion '+(n+1));n++};
 const reject=async f=>{let bad=false;try{await f()}catch{bad=true}check(bad)};
 const a='a'.repeat(40),b='b'.repeat(40),root='resultados/selae-interfaz.json',hip='resultados/hipica-complementaria.json',manifest='resultados/lnac/manifest.json',draw='resultados/lnac/extra82_2026-12-06.json';
 const docs={[root]:new Uint8Array([1]),[hip]:new Uint8Array([2]),[manifest]:new Uint8Array([3]),[draw]:new Uint8Array([4])};
 const hash=async b=>String(b[0]).repeat(64);
 const item=(code,digest,supplementDigest=null)=>({draft:{code,digest:String(digest).repeat(64),supplementDigest:supplementDigest===null?null:String(supplementDigest).repeat(64),date:'2026-12-06',drawId:'1330809098'}});
 function fixture({ancestor=true,published=true,mismatch=null,conflicts=[],events=[item('BONO',1),item('LOTU',1,2),item('LNAC',3,4)],blocked=[]}={}){
  const calls=[],plan={from:a,to:b,events,blocked,conflicts};
  const builder=create({planner:{index:async(release,read)=>{await read(root);return {release}},plan:()=>plan},readCommitArtifact:async(r,p)=>docs[p],isAncestor:async()=>ancestor,makeReader:r=>({assertPublished:async()=>{calls.push('proof');if(!published)throw Error()},readPublishedArtifact:async(r,p)=>{calls.push(p);return p===mismatch?new Uint8Array([9]):docs[p]}}),hashBytes:hash,decodeJson:()=>({draws:[{date:'2026-12-06',file:'./'+draw}]}),nationalArtifactPath:()=>draw});
  return {builder,calls,plan};
 }
 let f=fixture();check(await f.builder.build(a,b)===f.plan);check(f.calls.join(',')===['proof',root,hip,manifest,draw].join(','));
 f=fixture({events:[]});await f.builder.build(a,b);check(f.calls.length===4);
 for(const opts of [{ancestor:false},{published:false},{mismatch:root},{mismatch:draw},{conflicts:[{}]},{events:Array(129).fill(item('BONO',1))},{events:[item('BONO',9)]},{events:[item('LOTU',1,9)]},{events:[item('LNAC',3,9)]}]){f=fixture(opts);await reject(()=>f.builder.build(a,b))}
 f=fixture();await reject(()=>f.builder.build(a,a));check(f.calls.length===0);
 return n;
}
console.log('Pages plan builder: '+await runTests(createPagesPlanBuilder)+' checks');
