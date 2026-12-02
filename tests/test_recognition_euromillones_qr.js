'use strict';
const assert=require('node:assert/strict');
const {parse}=require('../src/recognition/euromillones-qr.js');
const {validateReceipt}=require('../src/recognition/receipt.js');
// Synthetic fixture only; unknown fields deliberately have no real validation data.
const raw='A=7;.1=0102030405:0102;S=00102JAN26:1;RI=11[S=00102JAN26:1,ZZZ00000];X=TEST';
const result=parse(raw);
assert.equal(result.status,'review');assert.equal(result.validation.ok,true);assert.equal(result.validation.ready,false);
const r=result.receipt;assert.equal(r.drawDate,'2026-01-02');assert.equal(r.drawCode,'001');
assert.deepEqual(r.selections,[{main:[1,2,3,4,5],extra:[1,2]}]);assert.equal(r.amountCents,null);
assert.equal(r.complements.elMillon,'ZZZ00000');assert.ok(Object.values(r.evidence).every(e=>e.source==='QR'&&e.state==='recognized'));assert.ok(!JSON.stringify(result).includes(raw));assert.ok(!JSON.stringify(result).includes('X=TEST'));
for(const e of Object.values(r.evidence))e.state='confirmed';assert.equal(validateReceipt(r).ready,true);
for(const value of [null,'','https://example.com','x'.repeat(5001),raw+'\n',raw+';.2=0607080910:0304',raw+';.2=invalid',raw+';.1=0102030405:0102',raw+';S=00102JAN26:1',raw+';A=2',raw+';RI=bad',raw.replace('0102030405','0101030405'),raw.replace('0102030405','0002030405'),raw.replace('0102;S','0113;S'),raw.replace('02JAN','31FEB'),raw.replace(':1;RI',':2;RI'),raw.replace('ZZZ00000','INVALID'),raw.replace('A=7;',''),raw.replace('RI=11[S=00102JAN26:1,ZZZ00000];','')]){
 const bad=parse(value);assert.equal(bad.status,'unsupported',String(value).slice(0,100));assert.equal(bad.receipt,null);
}
console.log('OK: synthetic Euromillones QR, explicit review, unknown amount, malformed and unsupported formats blocked');
