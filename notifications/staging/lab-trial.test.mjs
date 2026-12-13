import {createTrial} from './lab-trial.mjs';
async function trialTests(createTrial){
 let row=null,now=1000,seq=0,sends=0,checks=0;
 const check=x=>{if(!x)throw Error('trial assertion '+(checks+1));checks++};
 const clone=x=>x?{...x}:null;
 const store={get:async()=>clone(row),create:async r=>{if(row&&row.expires_at>r.now)return false;row={id:r.id,invite_hash:r.hash,public_key:r.publicKey,private_cipher:r.privateCipher,expires_at:r.expires,state:'invited'};return true},enroll:async(id,hash,c,t)=>{if(row?.id!==id||row.invite_hash!==hash||row.state!=='invited'||row.expires_at<=t)return false;row={...row,subscription_cipher:c,invite_hash:'',state:'enrolled'};return true},claim:async(id,t)=>{if(row?.id!==id||row.state!=='enrolled'||row.expires_at<=t)return false;row={...row,state:'claimed',private_cipher:'',subscription_cipher:null};return true},finish:async id=>{if(row?.id===id)row.state='finished';return true},clear:async()=>{row=null;return true}};
 const boxes=new Map();
 const cipher={seal:async(v,ctx)=>{const k='cipher'+(++seq);boxes.set(k,{v,ctx:JSON.stringify(ctx)});return k},open:async(k,ctx)=>{const o=boxes.get(k);if(o.ctx!==JSON.stringify(ctx))throw Error();return o.v}};
 const sub={endpoint:'https://web.push.apple.com/test',expirationTime:null,keys:{}};
 const trial=createTrial({store,nowSeconds:()=>now,randomHex:n=>String(++seq).padStart(n*2,'0'),digest:async x=>x+x,makeKeys:async()=>({privateJwk:{d:'private'},publicKey:'public'}),cipher,validateSubscription:async s=>{if(s!==sub)throw Error();return s},prepareGrouped:async()=>({ok:true,groupedCount:2}),send:async(k,s,count)=>{check(k.d==='private'&&s===sub);sends++;return {outcome:'accepted',status:201}}});
 check((await trial.deliver()).status===409);
 const a=await trial.setup();check(a.status===200);check(a.body.expiresAt===2800);check(!JSON.stringify(row).includes('"d":"private"'));check((await trial.setup()).status===409);
 check((await trial.config('bad')).status===403);check((await trial.config(a.body.invite)).body.publicKey==='public');
 check((await trial.enroll(a.body.invite,{})).status===400);check((await trial.deliver()).status===409);
 const concurrent=await Promise.all([trial.enroll(a.body.invite,sub),trial.enroll(a.body.invite,sub)]);
 check(concurrent.filter(x=>x.status===200).length===1);check(row.invite_hash==='');check((await trial.config(a.body.invite)).status===403);
 const deliveries=await Promise.all([trial.deliver(),trial.deliver()]);
 check(deliveries.filter(x=>x.body.ok).length===1);check(sends===1);check(row.private_cipher===''&&row.subscription_cipher===null);check((await trial.deliver()).status===409);
 check((await trial.clear()).body.ok);check(row===null);
 const grouped=await trial.setup();check((await trial.enroll(grouped.body.invite,sub)).status===200);
 const g=await Promise.all([trial.deliverGrouped(),trial.deliverGrouped()]);check(g.filter(x=>x.body.ok).length===1);check(g.find(x=>x.body.ok).body.groupedCount===2);check(sends===2);
 await trial.clear();
 const b=await trial.setup();now=2801;check((await trial.config(b.body.invite)).status===403);check((await trial.enroll(b.body.invite,sub)).status===403);check((await trial.setup()).status===200);
 return checks;
}
console.log('Lab trial assertions: '+await trialTests(createTrial));
