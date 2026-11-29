const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
function section(a,b){const i=html.indexOf(a),j=html.indexOf(b,i);assert(i>=0&&j>i,'Missing '+a);return html.slice(i,j)}
const code=section('function ticketEntries(','\nfunction detailContent(')+'\n'+section('function parseNumbers(','function saveGameEntry(')+'\n'+section('function saveEditedGameTicket(','function saveEditedTicket(');
const cases={bonoloto:{main:[1,2,3,4,5,6],extra:[0]},primitiva:{main:[1,2,3,4,5,6],extra:[1]},euromillones:{main:[1,2,3,4,5],extra:[1,2]},gordo:{main:[1,2,3,4,5],extra:[0]},eurodreams:{main:[1,2,3,4,5,6],extra:[1]},lototurf:{main:[1,2,3,4,5,6],horse:2,refund:0},quiniela:{sports:Array(14).fill('1'),pleno:['0','M']},quinigol:{sports:Array.from({length:6},()=>['1','0'])},quintuple_plus:{races:[1,2,3,4,5,6]}};
let tests=0;
for(const [game,editSelections] of Object.entries(cases)){
 for(const count of [1,2,6,20])for(const persist of [true,false]){
 const original={id:1,game,number:'old first',entries:Array.from({length:count},(_,i)=>'original '+i),date:'2026-11-29',price:5,extra:'old',source:'import',elige8:[0,1,2,3,4,5,6,7],metadata:{x:1}};
 const tickets=[original],alerts=[];let opened=0;
 const fields={editGameDate:'2026-11-29',editGamePrice:'5',editGameCode:'',editGameMillion:'',editGameJoker:''};
 const env={tickets,currentTicketId:1,document:{getElementById:id=>({value:fields[id]??''})},dateAllowed39:()=>true,alert:x=>alerts.push(x),editSelections,persistTickets:()=>persist,renderTickets:()=>{},openTicket:()=>opened++};
 new Function(...Object.keys(env),code+'\nsaveEditedGameTicket({preventDefault(){}});')(...Object.values(env));
 assert.equal(alerts.length,0,game+' alerts');
 if(persist){
 assert.equal(tickets[0].entries.length,count,game+' count');
 assert.deepEqual(tickets[0].entries.slice(1),original.entries.slice(1),game+' preservation');
 assert.equal(tickets[0].number,tickets[0].entries[0]);
 assert.notEqual(tickets[0].number,original.number);
 assert.equal(tickets[0].metadata,original.metadata);
 assert.equal(tickets[0].elige8,original.elige8);
 assert.equal(opened,1);
 }else{assert.equal(tickets[0],original);assert.equal(opened,0)}
 tests++;
 }
}
console.log('Ticket editing: '+tests+' save and rollback cases passed');
