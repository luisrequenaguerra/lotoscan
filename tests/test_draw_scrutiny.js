const fs=require('fs'),vm=require('vm'),assert=require('assert');
const games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json')).games;
const base=['BONO','LAPR','EMIL','ELGR','EDMS','LAQU','QGOL','LOTU','QUPL'];
for(const path of ['index.html','integracion-app/index.html']){
 const html=fs.readFileSync(path,'utf8'),start=html.indexOf('const DRAWS_LATEST_GAMES='),end=html.indexOf('function renderLatestDraws()',start);
 assert(start>=0&&end>start);
 const context={OFFICIAL_DRAWS_UI:games,LNAC_DRAWS_066:{},gameIcon:()=>'',displayableDraw:(code,d)=>d.issues.every(i=>code==='LOTU'&&i==='lototurf_C_R_semantics_pending_validation')};
 vm.createContext(context);vm.runInContext(html.slice(start,end),context);
 for(const code of base){
  const dates=context.drawsOfficialDates(code,games[code]);assert(dates.length>1,code);
  const card=context.drawsLatestCard(code,code);assert(card.includes('<details class="draws-prizes"><summary>Escrutinio y premios</summary>'),code);
  assert(card.includes('Consultar sorteo'));assert(card.includes('value="'+dates[1]+'"'));
  const historical=context.drawsPrizeContent(code,dates[1],games[code][dates[1]]);
  assert(historical.includes('Escrutinio del '+dates[1].split('-').reverse().join('/')));
  assert(historical.includes('Fuente: SELAE'));
 }
 const prim=context.drawsPrizeContent('LAPR','2026-12-07',games.LAPR['2026-12-07']);
 assert(prim.includes('103.412,97'));assert(prim.includes('558.816'));assert(prim.includes('Premios Joker'));assert(prim.includes('73.108'));
 const em=context.drawsPrizeContent('EMIL','2026-12-08',games.EMIL['2026-12-08']);
 assert(em.includes('total europeo'));assert(em.includes('El Millón'));assert(em.includes('>ES</small> 1'));assert(em.includes('>EU</small> 6'));
 assert(context.drawsPrizeContent('EDMS','2026-12-07',games.EDMS['2026-12-07']).includes('premios periódicos'));
 assert(context.drawsPrizeContent('LAQU','2026-12-06',games.LAQU['2026-12-06']).includes('Elige8'));
 assert.equal(context.drawsPrizeValue(null,true),'—');assert.equal(context.drawsPrizeValue('',true),'—');assert.equal(context.drawsPrizeValue('0',true).replace(/\s/g,''),'0,00€');
 assert.equal(context.drawsPrizeValue('-1'),'—');
 const hostile=context.drawsPrizeContent('BONO','2026-12-09',{prizes:[{product:'BONO',category_label:'<img onerror=alert(1)>',winners:null,amount_eur:'<script>'}]});
 assert(!hostile.includes('<img'));assert(!hostile.includes('<script>'));assert(hostile.includes('&lt;img'));
 assert(!prim.includes('dato no disponible'),'Complete Primitiva and Joker should not display a missing-data legend');
 assert(!em.includes('dato no disponible'),'El Millón does not require European winner count');
 assert(hostile.includes('—: dato no disponible.'));
 const prize={product:'BONO',category_label:'1ª',winners:'0',amount_eur:'0',winners_europe:null};
 const legend=(code,prizes)=>context.drawsPrizeContent(code,'2026-12-09',{prizes}).includes('—: dato no disponible.');
 assert(!legend('BONO',[prize]));
 for(const field of ['category_label','winners','amount_eur'])assert(legend('BONO',[{...prize,[field]:null}]),field);
 assert(legend('EMIL',[{...prize,product:'EMIL'}]));
 assert(!legend('EMIL',[{...prize,product:'EMIL',winners_europe:'0'}, {...prize,product:'EL_MILLON'}]));
 assert(legend('LAPR',[{...prize,product:'LAPR'},{...prize,product:'JOKER',winners:null}]));
 assert(!legend('BONO',[prize,{...prize,product:'JOKER',amount_eur:null}]));
 const nat=JSON.parse(fs.readFileSync('resultados/lnac/1330509097.json'));context.LNAC_DRAWS_066={'2026-12-03':nat};context.lnacDrawName=()=>'';
 const n=context.drawsLNACLatest();assert(n.includes('Extracciones y reintegros'));assert(!n.includes('Escrutinio y premios'));
 console.log('OK '+path+': 9 games, archived draws, complements, international counts, missing values, safe HTML and unchanged LNAC');
}
