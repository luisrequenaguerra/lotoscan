import {readFileSync} from 'node:fs';
import vm from 'node:vm';
async function runReceiverTests(installLabReceiver){
 let handlers={},shown=[],opened=[],focused=0,closed=0,waiting;
 const origin='https://staging.example.invalid';
 let windows=[];
 const self={location:{origin},registration:{showNotification:async(...a)=>shown.push(a)},clients:{matchAll:async()=>windows,openWindow:async url=>opened.push(url)},addEventListener:(name,fn)=>handlers[name]=fn};
 installLabReceiver(self);
 const assert=x=>{if(!x)throw Error('Receiver assertion failed')};let n=0;
 const check=x=>{assert(x);n++};
 check(Object.keys(handlers).sort().join(',')==='notificationclick,push');
 const event={waitUntil:p=>{waiting=p},data:{json(){throw Error('untrusted payload must be ignored')}}};
 handlers.push(event);await waiting;
 check(shown.length===1);check(shown[0][0]==='LotoScan · Prueba');check(shown[0][1].body==='La notificación de prueba funciona.');
 const click={waitUntil:p=>{waiting=p},notification:{close:()=>closed++,data:{url:'https://evil.example.invalid'}}};
 windows=[{url:origin+'/other',focus:async()=>{throw Error('not a lab window')}}];
 handlers.notificationclick(click);await waiting;
 check(closed===1);check(opened[0]===origin+'/lab/');
 windows=[{url:origin+'/lab/',focus:async()=>focused++}];
 handlers.notificationclick(click);await waiting;
 check(focused===1);check(opened.length===1);check(closed===2);
 return n;
}
const source=readFileSync(new URL('./lab/sw.js',import.meta.url),'utf8');
console.log('PWA lab receiver assertions: '+await runReceiverTests(self=>vm.runInNewContext(source,{self})));
