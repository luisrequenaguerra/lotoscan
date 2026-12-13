'use strict';
const {createDispatchPolicy}=require('./dispatch-policy.js');
function runDispatchTests(createDispatchPolicy){
 const p=createDispatchPolicy(), row=(device,ticket,ready=100,extra={})=>({installation_id:device,ticket_id:ticket,revision:1,ready_at:ready,expires_at:1000,status:'queued',...extra});
 const a=row('a','1'),b=row('a','2',150),c=row('b','1',150);
 const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
 const group=(installationId,...ids)=>({installationId,members:ids.map(ticketId=>({ticketId,revision:1}))});
 const attempt=(extra={})=>p.afterAttempt({attempts:1,outcome:'transient',now:100,expiresAt:1000,...extra});
 const throws=f=>{try{f();return false}catch{return true}};
 const tests=[
 [p.plan([a,b],219),[]],
 [p.plan([b,a],220),[group('a','1','2')]],
 [p.plan([a,b,c],270),[group('a','1','2'),group('b','1')]],
 [p.plan([a,row('a','3',221)],220),[group('a','1')]],
 [p.plan([a,row('a','2',150,{status:'sent'})],220),[group('a','1')]],
 [p.plan([row('a','1',100,{expires_at:200})],220),[]],
 [p.plan([row('a','1',100,{status:'cancelled'})],220),[]],
 [throws(()=>p.plan([a,a],220)),true],
 [throws(()=>p.plan([row('a','1',100,{revision:0})],220)),true],
 [p.plan(Array.from({length:101},(_,i)=>row('a',String(i))),220).map(g=>g.members.length),[100,1]],
 [attempt(),{action:'retry',at:130}],
 [attempt({attempts:3}),{action:'retry',at:220}],
 [attempt({retryAfterSeconds:300}),{action:'retry',at:400}],
 [attempt({outcome:'unknown'}),{action:'retry',at:130}],
 [attempt({attempts:5}),{action:'stop'}],
 [attempt({expiresAt:130}),{action:'stop'}],
 [attempt({outcome:'accepted'}),{action:'sent'}],
 [attempt({outcome:'invalid_endpoint'}),{action:'revoke_endpoint'}],
 [attempt({outcome:'configuration'}),{action:'pause_transport'}],
 [attempt({outcome:'permanent'}),{action:'stop'}],
 [throws(()=>attempt({attempts:0})),true],
 [throws(()=>attempt({outcome:'unexpected'})),true]
 ];
 for(const [actual,expected] of tests)if(!same(actual,expected))throw Error(JSON.stringify({actual,expected}));
 return tests.length;
}
console.log('Dispatch policy assertions passed: '+runDispatchTests(createDispatchPolicy));
