import {createPublicationIntake} from './publication-intake.mjs';
async function runTests(create){
 let n=0;const check=x=>{if(!x)throw Error('intake assertion '+(n+1));n++};
 const a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40),now=1800000000;
 const plan={from:a,to:b,events:[],blocked:[],conflicts:[]},signature='d'.repeat(64);
 const encode=s=>Uint8Array.from(Array.from(s),c=>c.charCodeAt(0)),decode=b=>JSON.parse(String.fromCharCode(...b));
 function fixture({base=a,active=null,auth=true,ancestor=true,published=true,replacement=true,valid=true}={}){
  const calls=[];
  const queue={checkpoint:async()=>base,active:async()=>active,validatePlan:()=>{if(!valid)throw Error()},submit:async()=>{calls.push('submit');return {state:'active',duplicate:active===b}},replaceActive:async()=>{calls.push('replace');return replacement}};
  const intake=create({queue,nowSeconds:()=>now,verify:async()=>auth,decodeJson:decode,verifyPublished:async()=>{calls.push('published');if(!published)throw Error()},isAncestor:async()=>{calls.push('ancestor');return ancestor}});
  return {calls,send:(body={v:1,op:'submit',plan},over={})=>intake.handle({timestamp:String(now),signature,bytes:encode(JSON.stringify(body)),...over})};
 }
 let f=fixture();check((await f.send()).status===202);check(f.calls.join(',')==='ancestor,published,submit');
 f=fixture({auth:false});check((await f.send()).status===401);check(!f.calls.length);
 f=fixture();check((await f.send(undefined,{timestamp:String(now-301)})).status===401);check((await f.send(undefined,{signature:'bad'})).status===401);check((await f.send(undefined,{bytes:new Uint8Array(98305)})).status===401);check(!f.calls.length);
 f=fixture();check((await f.send({v:1,op:'status'})).body.checkpoint===a);check(!f.calls.length);
 f=fixture({base:null});check((await f.send()).body.error==='baseline_required');
 f=fixture({base:c});check((await f.send()).body.error==='checkpoint_changed');
 f=fixture({base:b});check((await f.send()).body.state==='done');
 f=fixture({active:b});check((await f.send()).body.duplicate===true);check(f.calls.join(',')==='submit');
 f=fixture({active:c});check((await f.send()).status===202);check(f.calls.join(',')==='ancestor,ancestor,published,replace');
 f=fixture({active:c,replacement:false});check((await f.send()).body.error==='replacement_wait');
 f=fixture({ancestor:false});check((await f.send()).body.error==='not_successor');check(f.calls.join(',')==='ancestor');
 f=fixture({valid:false});check((await f.send()).status===400);check(!f.calls.length);
 f=fixture({published:false});let rejected=false;try{await f.send()}catch{rejected=true}check(rejected&&f.calls.join(',')==='ancestor,published');
 f=fixture();check((await f.send({v:1,op:'submit',plan:{...plan,conflicts:[{}]}})).status===400);check(!f.calls.length);
 return n;
}
console.log('Publication intake: '+await runTests(createPublicationIntake)+' checks');
