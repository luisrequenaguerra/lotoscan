import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPassPolicy} from './compact-pass-policy.mjs';
const games=JSON.parse(readFileSync(new URL('../../resultados/selae-interfaz.json',import.meta.url),'utf8')).games;
const policy=createPassPolicy();
for(const [game,code,first,last,extra,complements] of [
 ['primitiva','LAPR','2026-11-19','2026-11-21',[],{reintegro:2,joker:null}],
 ['eurodreams','EDMS','2026-11-16','2026-11-19',[1],null]
]){
 assert.ok(games[code][first]&&games[code][last],'historical draws absent '+code);
 const receipt={game,drawDate:first,drawCode:null,drawCount:2,subscription:1,modality:'simple',amountCents:null,combinationCount:1,selections:[{main:[1,2,3,4,5,6],extra}],...(complements?{complements}:{})};
 const record={kind:'receipt',schemaVersion:1,drawDates:[first,last],receipt};
 const dep=policy.dependencies(record);
 assert.ok(dep,code+' projection rejected');
 const keys=[code+':date:'+first,code+':date:'+last];
 assert.deepEqual(dep.keys,keys);
 const epochs=new Map([[keys[0],{epoch:1,ready:true}],[keys[1],{epoch:1,ready:false}]]);
 const input={record,ticketId:'receipt:pass-'+code,revision:1,epochs,trustedSnapshot:{games}};
 assert.equal(policy.check(input).state,'pending');
 epochs.set(keys[1],{epoch:1,ready:true});
 assert.equal(policy.check({...input,trustedSnapshot:{games:{[code]:{[last]:games[code][last]}}}}).state,'pending');
 const ready=policy.check(input);
 assert.equal(ready.state,'ready',code+' historical settlement incomplete');
 assert.equal(ready.evidence.length,2);
 assert.equal(policy.stillCurrent(ready,record,1,epochs),true);
 assert.equal(policy.stillCurrent(ready,record,2,epochs),false);
 epochs.set(keys[0],{epoch:2,ready:false});
 assert.equal(policy.stillCurrent(ready,record,1,epochs),false);
 assert.equal(policy.check(input).state,'pending');
 epochs.set(keys[0],{epoch:2,ready:true});
 const revised=policy.check(input);
 assert.equal(revised.state,'ready');assert.equal(revised.evidence[0].epoch,2);
 assert.equal(policy.stillCurrent(ready,record,1,epochs),false);
 assert.equal(policy.stillCurrent(revised,record,1,epochs),true);
 assert.equal(policy.dependencies({...record,drawDates:[last]}),null);
}
console.log('Compact pass policy: historical Primitiva and EuroDreams, full dependency vector, missing results, revision and correction; no dispatch.');
