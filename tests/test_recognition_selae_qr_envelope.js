'use strict';
const {parse,PRODUCTS}=require('../src/recognition/selae-qr-envelope.js');
let count=0;function ck(ok,label){if(!ok)throw Error(label);count++;}
const q=(p,tail,s='01210ENE26:1',w='0')=>'A=111111111;P='+p+';S='+s+';W='+w+';'+tail+';T=99999-0;';
for(const [id,game] of Object.entries(PRODUCTS)){const r=parse(q(id,['5','10'].includes(id)?'N=123;F=1;SE=2;DF=4':'.1=010203040506'));ck(r.game===game,'route '+id);}
const b=parse(q(2,'.1=010203040506.2=111213141516;R=0'));
ck(b.status==='structured'&&b.selections.length===2&&b.complements.reintegro===0,'bono');
ck(b.draw.date==='2026-01-10'&&b.draw.code==='012','spanish month');
ck(parse(q(2,'.1=010203040506;R=1','01210JAN26:1')).draw.date===b.draw.date,'observed english alias');
const e=parse(q(7,'.1=010203040506070809:01020304;RI=11[S=01310ENE26:1,BCD12000-BCD12399:BCD12400-BCD12755]'));
ck(e.status==='structured'&&e.selections[0].main.length===9&&e.selections[0].extra.length===4,'multiple structure');
ck(e.related[0].groups[0].draw.code==='013'&&e.related[0].groups[0].ranges.length===2,'separate related draw');
ck(parse(q(7,'.1=0102030405:0102;RI=11[S=00110ENE26:1,ABC12345]:[S=00211ENE26:1,DEF12345]')).related[0].groups.length===2,'multiple draw groups');
ck(parse(q(7,'.1=0102030405:0102;RI=11[S=00110ENE26:1,0b012345]')).status==='structured','historical syntax');
ck(parse(q(4,'.1=0102030405:00.2=1112131415')).selections[0].extra[0]===0,'shared grid retained');
ck(parse(q(14,'.1=010203040506:05','00110ENE26:2','1')).draw.count===2,'subscription retained');
ck(parse(q(1,'.1=010203040506;J=NO;R=0')).complements.joker==='NO','joker absent');
ck(parse(q(5,'N=123;F=2;SE=3;DF=2,4')).number==='00123','national padding');
ck(parse(q(10,'N=00000;F=10')).fractions===null,'missing details not inferred');
ck(parse(q(3,'.1=1X2,1,X;EF=13[B=1,FI=0102030405060708]')).status==='identified','sports not certified');
ck(parse('P=2;W=0;.1=010203040506').status==='identified','digital');
ck(!JSON.stringify(b).includes('111111111')&&!JSON.stringify(b).includes('99999-0'),'identifiers stripped');
for(const raw of [q(99,'.1=010203040506'),q(2,'.1=010203040506;P=7'),q(2,'.1=010203040506.1=111213141516'),q(2,'.2=010203040506'),q(2,'.1=123'),q(2,'.1=010203040506;R=10'),q(2,'.1=010203040506','00131FEB26:1'),q(2,'.1=010203040506;Z=1'),q(2,'.1=010203040506','00110ENE26:1','3'),q(7,'.1=0102030405:0102;RI=11[S=oops,ABC12345]'),q(5,'N=123;F=2;DF=1,1'),q(5,'N=123;F=2;DF=1'),q(2,'.1=010203040506;N=123'),q(2,'.1=010203040506')+';',null,'x'.repeat(5001)])ck(parse(raw).status==='unsupported','malformed');
console.log(count+' assertions passed');
