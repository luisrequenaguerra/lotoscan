import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const scope='https://luisrequenaguerra.github.io/lotoscan/',listeners={},shown=[],opened=[],focused=[];
let windows=[];
const self={registration:{scope,showNotification:async(title,options)=>shown.push({title,options})},clients:{
 matchAll:async options=>{assert.equal(options.type,'window');assert.equal(options.includeUncontrolled,true);return windows},
 openWindow:async url=>opened.push(url)
},addEventListener:(name,fn)=>{listeners[name]=fn}};
runInNewContext(readFileSync(new URL('../../sw.js',import.meta.url),'utf8'),{self,URL});
const type='lotoscan-personal-v1',single={type,title:'LotoScan',body:'Tienes un boleto comprobado.'},plural={...single,body:'Tienes boletos comprobados.'};
async function push(payload,raw=false){
 let pending=null;
 listeners.push({data:payload===null?null:{text:()=>raw?payload:JSON.stringify(payload)},waitUntil:p=>{assert.equal(pending,null);pending=p}});
 if(pending)await pending;
}
for(const input of [null,{},[],{...single,type:'lotoscan-personal'},{...single,type:'lotoscan-test'},{...single,body:'Boleto ficticio de prueba comprobado.'},{...single,url:'https://example.test'},{...single,title:'Premio'},{...single,body:'Has ganado 100 euros.'}])await push(input);
await push('{broken',true);await push('x'.repeat(513),true);
assert.equal(shown.length,0);
await push(single);await push(plural);
assert.equal(shown.length,2);
assert.equal(shown[0].title,'LotoScan');
assert.equal(shown[0].options.body,single.body);
assert.equal(shown[1].options.body,plural.body);
assert.equal(shown[0].options.icon,scope+'icons/icon-192.png');
assert.equal(JSON.stringify(shown[0].options.data),JSON.stringify({type}));
assert.equal(Object.hasOwn(shown[0].options,'tag'),false,'never replace a separate legitimate group');
let closed=0;
async function click(data){
 let pending=null;
 listeners.notificationclick({notification:{data,close:()=>closed++},waitUntil:p=>{pending=p}});
 if(pending)await pending;
}
const client=(url,fail=false)=>({url,focus:async()=>{if(fail)throw Error('closed');focused.push(url)}});
windows=[client(scope+'preview-reconocimiento/'),client('https://elsewhere.test/'),client(scope+'index.html')];
await click({type:'lotoscan-personal'});await click({type,url:'https://elsewhere.test/'});
assert.equal(closed,0);
await click({type});assert.deepEqual(focused,[scope+'index.html']);assert.equal(opened.length,0);
windows=[client(scope,true),client(scope+'preview-reconocimiento/')];await click({type});
assert.deepEqual(opened,[scope]);assert.equal(closed,2);
windows=[];await click({type});assert.deepEqual(opened,[scope,scope]);
console.log('Production push receiver: actual main service worker, fixed personal payloads, pilot rejection, icon, no wallet access, focus without reload and fixed root passed');

const targetType='lotoscan-personal-v2',a='a'.repeat(32),b='b'.repeat(32);
const target={type:targetType,title:'LotoScan',body:single.body,ticketIds:[a]};
const group={...target,body:plural.body,ticketIds:[a,b]};
const before=shown.length;
for(const invalid of [{...target,ticketIds:[]},{...target,ticketIds:[a,a]},{...target,ticketIds:['https://evil.test']},{...target,ticketIds:[a,b]},{...target,url:'https://evil.test'},{...group,ticketIds:Array.from({length:101},(_,i)=>i.toString(16).padStart(32,'0'))}])await push(invalid);
assert.equal(shown.length,before);
await push(target);await push(group);
assert.equal(shown.length,before+2);
assert.deepEqual(JSON.parse(JSON.stringify(shown.at(-1).options.data)),{type:targetType,ticketIds:[a,b]});
const posted=[];
windows=[{...client(scope+'preview-reconocimiento/'),postMessage:m=>posted.push(m)},{...client(scope),postMessage:m=>posted.push(m)}];
await click({type:targetType,ticketIds:[a,b]});
assert.deepEqual(JSON.parse(JSON.stringify(posted)),[{type:'LOTOSCAN_OPEN_NOTIFIED_TICKETS',ticketIds:[a,b]}]);
windows=[];await click({type:targetType,ticketIds:[a]});
assert.equal(opened.at(-1),scope+'#notified='+a);
const previous=opened.length;await click({type:targetType,ticketIds:['../bad']});assert.equal(opened.length,previous);
console.log('Targeted receiver: malformed IDs rejected, legacy compatible, warm and cold click passed');

const diagnostic={type:'lotoscan-diagnostic-v1',title:'LotoScan',body:'Notificación de prueba. Todo listo si puedes leer este aviso.'};
const n=shown.length;await push({...diagnostic,body:single.body});await push({...diagnostic,url:'https://evil.test'});assert.equal(shown.length,n);await push(diagnostic);assert.equal(shown.length,n+1);assert.equal(shown.at(-1).options.body,diagnostic.body);await click({type:diagnostic.type});assert.equal(opened.at(-1),scope);

const capabilityReplies=[];
listeners.message({data:{type:'LOTOSCAN_QUERY_NOTIFICATION_CAPABILITY'},source:{url:scope+'preview-reconocimiento/'},ports:[{postMessage:m=>capabilityReplies.push(m)}]});
listeners.message({data:{type:'LOTOSCAN_QUERY_NOTIFICATION_CAPABILITY'},source:{url:scope},ports:[{postMessage:m=>capabilityReplies.push(m)}]});
assert.deepEqual(JSON.parse(JSON.stringify(capabilityReplies)),[{targetedVersion:2}]);
