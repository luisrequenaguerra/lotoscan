'use strict';
function build(p,v){
 const once=(s,a,b)=>{if(!s.includes(a)||s.indexOf(a)!==s.lastIndexOf(a))throw Error('Missing/ambiguous '+a.slice(0,100));return s.replace(a,b);};
 const range=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);if(i<0||j<0)throw Error('Missing '+a+' / '+b);return s.slice(i,j);};
 const ids={home:'appHome',tickets:'appWallet',draws:'appDraws',results:'appBalance',gameForms:'appGameForms'};
 function split(s){let out=[],start=0,depth=0,q='';for(let i=0;i<s.length;i++){const c=s[i];if(q){if(c==='\\')i++;else if(c===q)q='';continue;}if(c==='"'||c==="'")q=c;else if(c==='('||c==='[')depth++;else if(c===')'||c===']')depth--;else if(c===','&&!depth){out.push(s.slice(start,i).trim());start=i+1;}}out.push(s.slice(start).trim());return out;}
 function scope(css,original){
  css=css.replace(/\/\*[\s\S]*?\*\//g,'');let i=0,out='';
  while(i<css.length){let start=css.indexOf('{',i);if(start<0){if(css.slice(i).trim())throw Error('Unparsed CSS');break;}const sel=css.slice(i,start).trim();let depth=1,j=start+1,q='';
   for(;j<css.length&&depth;j++){const c=css[j];if(q){if(c==='\\')j++;else if(c===q)q='';continue;}if(c==='"'||c==="'")q=c;else if(c==='{')depth++;else if(c==='}')depth--;}
   if(depth)throw Error('CSS unbalanced '+sel);const body=css.slice(start+1,j-1);i=j;
   if(sel.startsWith('@media')){out+=sel+'{'+scope(body,original)+'}\n';continue;}
   if(sel.startsWith('@keyframes')){if(original)out+=sel+'{'+body+'}\n';continue;}
   if(sel.startsWith('@'))throw Error('Unknown at-rule '+sel);
   const selectors=split(sel).flatMap(s=>{
    if(original){s=s.replace(/#(home|tickets|draws|results|gameForms)\b/g,(_,k)=>'#'+ids[k]);if(/^(:root|\*|body|\.app|header|nav|\.brand(?:-home|-copy|mark)?\b|\.subbrand\b)/.test(s))return [s];return [':where(.originalUI) '+s];}
    if(/^(?:\*|body|main|header|\.brandCopy|\.brandmark)(?:\b|$)/.test(s)||s==='[hidden]')return [];return [':where(.scannerUI) '+s];
   });
   if(selectors.length)out+=selectors.join(',')+'{'+body+'}\n';
  }return out;
 }
 const styles=s=>[...s.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n');
 const css=scope(styles(p),true)+'\n'+scope(styles(v),false)+'\n[hidden]{display:none!important} #appNotice:not(:empty){font-size:12px;line-height:1.5;color:#777b70;margin:12px 0} .originalUI .ticket-preview-row+.ticket-preview-row{margin-top:8px}.originalUI .ticket-preview-row .ticket-number{overflow-wrap:anywhere}.originalUI .ticket-preview-row.is-prized .ticket-number{color:#4b795e}.originalUI .ticket-preview-row .ticketmeta{margin:0 0 3px}.originalUI .ticket-preview-more{margin-top:7px;color:var(--olive);font-weight:650} .scannerUI #resultTicket .summaryBall.complement-hit,.scannerUI .receipt-day-comparison .summaryBall.complement-hit{background:#e8ece3;color:#43513c;border:2px solid #65715c}.scannerUI #resultTicket .summaryBall.special-hit,.scannerUI .receipt-day-comparison .summaryBall.special-hit{background:#e8ece3;color:#43513c;border:2px solid #65715c}.scannerUI .receipt-day-comparison .summaryBall{background:#eeece5;color:#383c33;border:1px solid #deded3;width:clamp(31px,9vw,39px);height:clamp(31px,9vw,39px)}.scannerUI .receipt-day-comparison .summaryBall.hit{background:#65715c;border-color:#65715c;color:#fff}.scannerUI .receipt-day-comparison{margin-top:8px}.scannerUI .receipt-day-comparison .summaryBet{padding-top:8px}';
 const navStyle='\n#appNav button{color:#62675c} #appNav button b{display:grid;place-items:center;min-width:40px;height:26px;border-radius:20px;line-height:1} #appNav button[aria-current="page"]{color:#526148;font-weight:700} #appNav button[aria-current="page"] b{background:#65715c;color:#fff;font-weight:400}';
 const header=range(p,'<header>','</header>')+'</header>';
 const section=(id,next)=>range(p,'<section id="'+id+'"','<section id="'+next+'"').trim().replace('id="'+id+'" class="screen'+(id==='home'?' active':'')+'"','id="'+ids[id]+'"'+(id==='home'?'':' hidden'));
 const home=section('home','scan');
 const withoutBack=s=>once(s,'<button class="back" onclick="go(\'home\')">← Volver</button>','').replace(/^(<section[^>]*>)\n\n/,'$1\n');
 let wallet=withoutBack(section('tickets','ticketDetail')).replace(/<section id="lnacIntegration066"[\s\S]*?<\/section>/,'');
 wallet=once(wallet,'onclick="exportTicketsBackup084()"','id="appExport"');
 wallet=once(wallet,'onclick="document.getElementById(\'backupFile084\').click()"','id="appImport"');
 wallet=once(wallet,'id="backupFile084"','id="appImportFile"');
 wallet=once(wallet,' onchange="importTicketsBackup084(this)"','');
 wallet=once(wallet,'Puedes recuperarlos después sin borrar los actuales.','Puedes recuperar una copia sin borrar tus boletos actuales.');
 wallet=once(wallet,'La importación añade boletos que falten; nunca elimina los que ya tienes.','La importación añade boletos que falten. Si hay versiones incompatibles de un mismo boleto, no modifica nada.');
 wallet=once(wallet,'Los décimos iniciales son datos de muestra. Los históricos no oficiales solo permiten cotejos orientativos. Los boletos se guardan solo en este navegador, sin sincronización.','Los boletos de prueba se guardan solo en este navegador, sin sincronización ni modificación de la cartera original.');
 const draws=withoutBack(section('draws','results')),balance=withoutBack(range(p,'<section id="results"','<p class="notice" style="text-align:center">LotoScan').trim().replace('id="results" class="screen"','id="appBalance" hidden')),chooser=section('gameForms','gameEntry');
 const navIds={...ids,scan:'scanPanel'},nav=(range(p,'<nav>','</nav>')+'</nav>').replace('<nav>','<nav id="appNav" aria-label="Navegación principal">').replace('class="active" data-tab="home"','class="active" aria-current="page" data-tab="home"').replace(/data-tab="([^"]+)"/g,(_,k)=>'data-tab="'+k+'" data-screen="'+navIds[k]+'"');
 let h=once(v,'<title>LotoScan · Pruebas Euromillones</title>','<meta name="theme-color" content="#f5f3ed"><title>LotoScan · Integración experimental</title>');
 h=h.replace(/<style>[\s\S]*?<\/style>/,'<style>'+css+navStyle+'</style>');
 const oldHeader=range(h,'<header>','</header>')+'</header>';
 h=once(h,'<main>'+oldHeader,'<main class="app">'+header+'<div class="originalUI">'+[home,wallet,draws,balance,chooser].join('\n')+'</div><div class="scannerUI">');
 h=once(h,'<div id="scanPanel">','<div id="scanPanel" hidden>');
 h=once(h,'Revisar y comprobar</button>','Guardar y comprobar</button>');
 h=once(h,'<button id="resultNew" type="button" class="wide primary">Escanear otro boleto</button>','<button id="resultNew" type="button" class="wide primary">Escanear otro boleto</button><button id="appResultWallet" type="button" class="wide">Ver mis boletos</button><button id="appResultDelete" type="button" class="wide secondaryAction" hidden>Eliminar de cartera de pruebas</button>');
 h=once(h,'Versión experimental: el boleto no se guarda. El resultado no verifica su autenticidad.','El resultado no verifica la autenticidad del boleto.');
 h=once(h,'<p class="notice">Sin almacenamiento local. Los datos se pierden al recargar. No se envían los números ni el código a SELAE. Las modalidades avanzadas siguen en investigación.</p></main><script>','</div><p id="appNotice" role="status" aria-live="polite"></p><div class="originalUI"><p class="notice" style="text-align:center">LotoScan · Escáner y entrada manual · Versión de pruebas</p></div></main>'+nav+'<script>');
 h=once(h,"r.evidence.drawCode={source:'QR',state:'confirmed'};","if(r.drawCode!=null)r.evidence.drawCode={source:'QR',state:'confirmed'};else delete r.evidence.drawCode;");
 let ui=[range(p,'function gameLabel(g){','\n'),range(p,'function money38(n){','\n'),range(p,'function ticketStatus(t){','\n'),range(p,'function sortedTickets(items,mode=','function ticketCard(t){'),range(p,'function ticketCard(t){','function openTicketByIndex072'),range(p,'const GAME_GLYPHS=','\nwindow.addEventListener(\'error\''),range(p,'const DRAWS_LATEST_GAMES=','\n</script>')].join('\n').replace("const dates=Object.keys(catalog).filter(d=>/^\\d{4}-\\d{2}-\\d{2}$/.test(d)&&catalog[d]?.result)","const dates=Object.keys(catalog).filter(d=>/^\\d{4}-\\d{2}-\\d{2}$/.test(d)&&catalog[d]?.result&&catalog[d]?.source?.provider==='SELAE'&&catalog[d]?.draw?.date===d&&catalog[d]?.draw?.game_id===code&&displayableDraw(code,catalog[d]))").replace("extras.push('Complementario: '+String(r.complementary).padStart(2,'0'))","extras.push((code==='LOTU'?'Caballo ganador: ':'Complementario: ')+String(r.complementary).padStart(2,'0'))").replace("Number(r.prize)>0?money38(r.prize):'Importe no publicado'","r.periodic?.length?r.periodic.map(p=>money38(p.monthly)+'/mes').join(' · '):Number(r.prize)>0?money38(r.prize):'Importe no publicado'");
 ui=once(ui,"<div class=\"ticket-number\">${esc(t.number||'Apuesta')}</div>","${renderTicketPreview(t)}");
 ui=once(ui,"${t.entries?.length?t.entries.length+' apuesta(s) · ':''}","${t.combinations?.multi?(t.combinations.combinationCount?t.combinations.combinationCount+' combinaciones · ':'Múltiple · '):t.entries?.length?t.entries.length+' apuesta(s) · ':''}${t.combinations?.drawCount?t.combinations.drawCount+' sorteos · ':''}");
 const balanceRenderer=range(p," const warnings=[];\n if(x.missing)","function openOfficialForCurrentTicket()").trim().replace(/\}\s*$/,'').replace("g.missing||g.pending?'Balance provisional'","g.provisional?'Balance provisional'");
 const renderer=`<script>
function createOriginalUI({getGames,getNational,open,begin,labels}){
 let tickets=[],LNAC_DRAWS_066={},OFFICIAL_DRAWS_UI={},officialUiState='';
 const GAME_DEFS=Object.fromEntries(Object.entries(labels).map(([k,label])=>[k,{label}]));
 // A historic LOTU marker concerns C/R interpretation, not missing publication.
 function displayableDraw(code,draw){
  if(!Array.isArray(draw?.issues))return false;
  if(code!=='LOTU')return draw.issues.length===0;
  if(draw.issues.some(x=>x!=='lototurf_C_R_semantics_pending_validation'))return false;
  const w=draw.result,raw=/^\\s*(\\d{1,2}(?:\\s*-\\s*\\d{1,2}){5})\\s+C\\((\\d{1,2})\\)\\s+R\\((\\d)\\)\\s*$/.exec(w?.raw_combination||'');
  return !!raw&&Array.isArray(w.numbers)&&w.numbers.length===6&&new Set(w.numbers).size===6&&w.numbers.every(n=>Number.isInteger(n)&&n>=1&&n<=31)&&Number.isInteger(w.complementary)&&w.complementary>=1&&w.complementary<=12&&Number.isInteger(w.reintegro)&&w.reintegro>=0&&w.reintegro<=9&&Number(raw[2])===w.complementary&&Number(raw[3])===w.reintegro&&raw[1].split('-').map(Number).sort((a,b)=>a-b).join(',')===w.numbers.slice().sort((a,b)=>a-b).join(',');
 }
 const checkTicket38=t=>t.result;
 function openTicket(i){const t=tickets.find(t=>t.id===i);if(t)open(t.recordId);}
 function openGameForm(game){begin(game==='quintuple_plus'?'quintuple':game);}
 ${ui}
 function renderTicketPreview(t){
  const v=t.combinations;
  if(!v||!v.rows.length)return '<div class="ticket-number">'+esc(t.number||'Apuesta')+'</div>';
  const labels=v.count>1;
  const rows=v.rows.map(row=>'<div class="ticket-preview-row'+(row.prize?' is-prized':'')+'">'+(labels?'<div class="ticketmeta">Apuesta '+row.index+(row.prize?' · Premiada':'')+'</div>':'')+'<div class="ticket-number">'+esc(row.number)+'</div>'+(row.extra&&v.extraLabel?'<div class="ticketmeta">'+esc(v.extraLabel+': '+row.extra)+'</div>':'')+'</div>').join('');
  return rows+(v.hidden?'<div class="ticketmeta ticket-preview-more">+ '+v.hidden+' apuesta'+(v.hidden===1?' más':'s más')+'</div>':'')+(v.shared.length?'<div class="ticketmeta">Premio adicional: '+esc(v.shared.join(' · '))+'</div>':'');
 }
 function renderBalance(el,x,balancePeriod){const m=n=>money38(n/100);
 document.querySelectorAll('.balance-filters button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.period===balancePeriod)));
 ${balanceRenderer}
 }
 function setRecords(items){tickets=items;}
 function renderCards(target,items,empty){const node=document.getElementById(target);node.innerHTML=items.length?items.map(ticketCard).join(''):'<div class="empty">'+esc(empty)+'</div>';for(const btn of node.querySelectorAll('button.ticket')){const i=Number(btn.getAttribute('onclick')?.match(/\\d+/)?.[0]);btn.removeAttribute('onclick');btn.onclick=()=>openTicket(i);}}
 function renderHome(){renderCards('homeTickets',sortedTickets(tickets,'prizes').slice(0,2),'Tus boletos aparecerán aquí cuando registres el primero.');}
 function renderWallet(){const filter=document.getElementById('gameFilter').value;const shown=sortedTickets(filter==='all'?tickets:tickets.filter(t=>t.game===filter));renderCards('allTickets',shown,tickets.length?'Todavía no tienes boletos de este sorteo.':'Todavía no tienes boletos. Escanea tu primer boleto o introdúcelo manualmente.');document.getElementById('ticketCount').textContent=tickets.length+' boletos';document.getElementById('portfolioSummary').textContent=shown.length+' boletos · '+shown.filter(t=>['won','lost','candidate'].includes(t.result.state)).length+' con resultado';}
 function renderDraws(status){OFFICIAL_DRAWS_UI=getGames();LNAC_DRAWS_066=getNational();officialUiState=status;renderLatestDraws();}
 function renderGames(){renderHomeGames();renderGameChooser();for(const b of document.querySelectorAll('#homeGameGrid button,#gameChooser button')){const match=b.getAttribute('onclick')?.match(/openGameForm\\(['"]([^'"]+)['"]\\)/);b.removeAttribute('onclick');if(match)b.onclick=()=>openGameForm(match[1]);}}
 return {setRecords,renderHome,renderWallet,renderDraws,renderBalance,renderGames};
}
</script>`;
 return once(h,'</script></body></html>','</script>'+renderer+'<script src="../integration/wallet-v1.js"></script><script src="../integration/prize-engine.js"></script><script src="../integration/wallet-service.js"></script><script src="../integration/app-shell.js"></script></body></html>');
}
const fs=require('node:fs');
const output=build(fs.readFileSync('index.html','utf8'),fs.readFileSync('preview-reconocimiento/index.html','utf8'));
const path='integracion-app/index.html';
if(process.argv.includes('--check')){if(fs.readFileSync(path,'utf8')!==output)throw Error('Regenera la aplicación experimental');}else{fs.mkdirSync('integracion-app',{recursive:true});fs.writeFileSync(path,output);}
