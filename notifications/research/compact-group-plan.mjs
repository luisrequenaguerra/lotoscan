// Pure laboratory planner, not a production sender.
function planGroup({owner,rows,now,windowSeconds=120,maxDraws=5,maxTickets=50}){
 if(typeof owner!=='string'||!Number.isSafeInteger(now)||!Array.isArray(rows)||windowSeconds!==120||maxDraws!==5||maxTickets!==50)throw Error('invalid input');
 const eligible=rows.filter(r=>r.owner===owner&&r.ready===true&&r.readyAt<=now&&r.availableAt<=now&&r.state==='pending');
 const final=eligible.filter(r=>Array.isArray(r.members)&&r.members.length>0&&r.members.every(m=>['won','lost','matched_unpaid'].includes(m.state))).sort((a,b)=>a.readyAt-b.readyAt||a.draw.localeCompare(b.draw));
 if(!final.length)return {state:'idle'};
 const oldest=final[0].readyAt;
 if(oldest+windowSeconds>now)return {state:'waiting',nextAt:oldest+windowSeconds};
 const groups=[],ids=new Set(),draws=new Set();
 for(const row of final){
  if(row.readyAt>oldest+windowSeconds||groups.length===maxDraws||ids.size+row.members.length>maxTickets)break;
  if(draws.has(row.draw)||row.members.some(m=>ids.has(m.ticketId))||new Set(row.members.map(m=>m.ticketId)).size!==row.members.length)return {state:'unsupported_overlap'};
  if(!Number.isSafeInteger(row.revision)||!Number.isSafeInteger(row.epoch))throw Error('invalid fence');
  draws.add(row.draw);row.members.forEach(m=>ids.add(m.ticketId));
  groups.push({draw:row.draw,revision:row.revision,epoch:row.epoch});
 }
 return groups.length?{state:'ready',owner,groups,ticketIds:[...ids]}:{state:'unsupported_size'};
}
export {planGroup};
