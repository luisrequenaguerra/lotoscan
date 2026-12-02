/* Experimental adapters for the published preview's existing validators.
 * Only one daily draw; no inference of related draw identity or cross-prefix ranges.
 * Return review candidates, never confirmed receipts, results or raw identifiers. */
'use strict';
const envelope=require('./selae-qr-envelope.js');
function createAdapters({validateBonoloto,validateReceipt,expandMillionRanges}){
 if([validateBonoloto,validateReceipt,expandMillionRanges].some(f=>typeof f!=='function'))throw Error('Missing receipt validators');
 const reject=reason=>({status:'unsupported',reason,receipt:null});
 function parse(raw){
  const q=envelope.parse(raw);
  if(q.status!=='structured')return reject(q.reason||'unstructured');
  if(!['bonoloto','euromillones'].includes(q.game))return reject('game_pending');
  if(q.draw?.count!==1||q.subscription!==0)return reject('multi_draw_pending');
  const s=q.selections,bono=q.game==='bonoloto';
  const simple=s.every(row=>row.main.length===(bono?6:5)&&row.extra.length===(bono?0:2));
  if(!simple&&s.length!==1)return reject('mixed_blocks');
  const modality=simple?(s.length===1?'simple':'several'):'multiple';
  const r={game:q.game,drawDate:q.draw.date,drawCode:q.draw.code,drawCount:1,modality,selections:s.map(x=>({main:x.main.slice(),extra:x.extra.slice()})),amountCents:null,complements:{},evidence:{}};
  const fields=['game','drawDate','drawCode','modality','selections'];
  let relatedDraw=null;
  if(q.complements.joker!==null)return reject('unexpected_joker');
  if(bono){
   if(q.related.length||q.complements.reintegro===null)return reject('incomplete_bonoloto');
   if(modality==='simple')return reject('minimum_two_bets');
   if(modality==='multiple')r.multipleSize=s[0].main.length;
   r.complements.reintegro=q.complements.reintegro;fields.push('complements.reintegro');
  }else{
   if(q.complements.reintegro!==null||q.related.length!==1)return reject('unexpected_related');
   const related=q.related[0];
   // Product 11 appears in the historical example, p. 226. Current physical samples pending.
   if(related.productId!=='11'||related.groups.length!==1)return reject('related_product_or_groups_pending');
   const g=related.groups[0];
   relatedDraw={...g.draw};
   if(g.draw.count!==1||g.draw.date!==q.draw.date)return reject('related_draw_pending');
   // The existing checking engine is indexed by main draw date, not the related draw number.
   const expanded=expandMillionRanges(g.ranges.map(x=>x.first+'-'+x.last).join('\n'));
   if(expanded.error)return reject('million_range_pending');
   r.complements.elMillon=modality==='simple'?(expanded.codes.length===1?expanded.codes[0]:null):expanded.codes;
   fields.push('complements.elMillon');
  }
  for(const key of fields)r.evidence[key]={source:'QR',state:'recognized'};
  const validate=bono?validateBonoloto:validateReceipt;
  // Validate a temporary confirmed copy solely to detect missing codes and other incomplete fields.
  // Never expose or store this copy.
  const test={...r,evidence:Object.fromEntries(fields.map(k=>[k,{source:'QR',state:'confirmed'}]))};
  const v=validate(test);
  if(!v.ready)return reject('incomplete_or_invalid_receipt');
  return {status:'review',receipt:r,relatedDraw,validation:validate(r),experimental:true};
 }
 return Object.freeze({parse});
}
module.exports=Object.freeze({createAdapters});
