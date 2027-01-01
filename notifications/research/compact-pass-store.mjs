// LAB ONLY. Durable full-dependency fence for one multi-date receipt.
const schema=`
CREATE TABLE lab_pass(
 owner TEXT NOT NULL,ticket_id TEXT NOT NULL,revision INTEGER NOT NULL,
 dependencies TEXT NOT NULL CHECK(json_valid(dependencies)),
 cipher TEXT,state TEXT NOT NULL CHECK(state IN('pending','dispatching','sent','stopped','revoked')),
 evidence TEXT,lease TEXT,lease_until INTEGER,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 4),
 available_at INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(owner,ticket_id),
 CHECK((state='dispatching')=(lease IS NOT NULL AND lease_until IS NOT NULL)),
 CHECK((state IN('sent','stopped','revoked'))=(cipher IS NULL))
) WITHOUT ROWID;
CREATE TRIGGER lab_pass_revoke AFTER UPDATE OF enabled ON lab_installations
WHEN NEW.enabled=0 AND OLD.enabled=1 BEGIN
 UPDATE lab_pass SET state='revoked',cipher=NULL,evidence=NULL,lease=NULL,lease_until=NULL
 WHERE owner=NEW.id AND state IN('pending','dispatching');
END;
`;
function createPassStore({db,nowSeconds}){
 const q=(s,...a)=>db.prepare(s).bind(...a);
 async function one(s,...a){
  const r=await q(s,...a).all();
  if(!r.success||!Array.isArray(r.results)||r.results.length>1)throw Error('pass write');
  return r.results[0]??null;
 }
 // The caller must derive the dependencies from an authenticated receipt.
 // No public registration API is implemented in this laboratory.
 async function register({owner,ticketId,revision,keys,cipher}){
  if(!Array.isArray(keys)||keys.length<2||keys.length>31||new Set(keys).size!==keys.length||!keys.every(k=>/^[A-Z]{4}:date:\d{4}-\d{2}-\d{2}$/.test(k))||!Number.isSafeInteger(revision)||revision<1||typeof cipher!=='string'||!cipher)throw Error('registration');
  return !!await one("INSERT INTO lab_pass(owner,ticket_id,revision,dependencies,cipher,state) SELECT id,?,?,?,?,'pending' FROM lab_installations WHERE id=? AND enabled=1 AND expires_at>? ON CONFLICT(owner,ticket_id) DO UPDATE SET revision=excluded.revision,dependencies=excluded.dependencies,cipher=excluded.cipher,attempts=0,available_at=0 WHERE excluded.revision>lab_pass.revision AND lab_pass.state='pending' RETURNING revision",ticketId,revision,JSON.stringify([...keys].sort()),cipher,owner,nowSeconds());
 }
 async function read(owner,ticketId){
  return await q("SELECT p.* FROM lab_pass p JOIN lab_installations i ON i.id=p.owner WHERE p.owner=? AND p.ticket_id=? AND p.state='pending' AND p.attempts<4 AND p.available_at<=? AND i.enabled=1 AND i.expires_at>?",owner,ticketId,nowSeconds(),nowSeconds()).first();
 }
 const guard=ev=>"json_array_length(p.dependencies)=json_array_length("+ev+") AND NOT EXISTS(SELECT 1 FROM json_each(p.dependencies) d WHERE NOT EXISTS(SELECT 1 FROM json_each("+ev+") v JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':') WHERE json_extract(v.value,'$.key')=d.value AND json_extract(v.value,'$.epoch')=e.epoch AND e.ready=1))";
 async function reserve(row,plan,lease){
  if(!row||plan?.state!=='ready'||plan.ticketId!==row.ticket_id||plan.revision!==row.revision||!Array.isArray(plan.evidence)||JSON.stringify(plan.evidence.map(x=>x.key))!==row.dependencies||!plan.evidence.every(x=>Number.isSafeInteger(x.epoch)&&x.epoch>0))return null;
  const ev=JSON.stringify(plan.evidence),t=nowSeconds();
  return await one("UPDATE lab_pass AS p SET state='dispatching',evidence=?,lease=?,lease_until=?,attempts=attempts+1 WHERE owner=? AND ticket_id=? AND revision=? AND cipher=? AND dependencies=? AND state='pending' AND attempts<4 AND available_at<=? AND EXISTS(SELECT 1 FROM lab_installations i WHERE i.id=p.owner AND i.enabled=1 AND i.expires_at>?) AND "+guard("?")+" RETURNING owner,ticket_id,revision,lease,attempts,(SELECT generation FROM lab_installations WHERE id=lab_pass.owner) AS generation,(SELECT endpoint_cipher FROM lab_installations WHERE id=lab_pass.owner) AS endpointCipher",ev,lease,t+120,row.owner,row.ticket_id,row.revision,row.cipher,row.dependencies,t,t,ev,ev);
 }
 async function authorized(job){
  const t=nowSeconds();
  return !!await q("SELECT 1 AS ok FROM lab_pass p JOIN lab_installations i ON i.id=p.owner WHERE p.owner=? AND p.ticket_id=? AND p.revision=? AND p.lease=? AND p.state='dispatching' AND p.lease_until>? AND i.enabled=1 AND i.expires_at>? AND i.generation=? AND i.endpoint_cipher=? AND "+guard("p.evidence"),job.owner,job.ticket_id,job.revision,job.lease,t,t,job.generation,job.endpointCipher).first();
 }
 async function settle(job,outcome,retryAfter=0){
  if(!['accepted','unsent','unknown','retry429'].includes(outcome))throw Error('outcome');
  const t=nowSeconds();let state=outcome==='accepted'?'sent':outcome==='unsent'?'pending':'stopped',next=0;
  if(outcome==='retry429'&&job.attempts<4){
   const delay=Math.max(60*2**(job.attempts-1),retryAfter);
   if(Number.isSafeInteger(delay)&&delay<=86400){state='pending';next=t+delay}
  }
  const r=await one("UPDATE lab_pass SET state=?,cipher=CASE WHEN ?='pending' THEN cipher ELSE NULL END,evidence=NULL,lease=NULL,lease_until=NULL,available_at=?,attempts=max(0,attempts-?) WHERE owner=? AND ticket_id=? AND revision=? AND lease=? AND lease_until>? AND state='dispatching' RETURNING ticket_id",state,state,next,+(outcome==='unsent'),job.owner,job.ticket_id,job.revision,job.lease,t);
  return r?(state==='pending'&&outcome==='retry429'?'retry':state):'unconfirmed';
 }
 async function expire(owner,ticketId){
  return !!await one("UPDATE lab_pass SET state='stopped',cipher=NULL,evidence=NULL,lease=NULL,lease_until=NULL WHERE owner=? AND ticket_id=? AND state='dispatching' AND lease_until<=? RETURNING ticket_id",owner,ticketId,nowSeconds());
 }
 return Object.freeze({register,read,reserve,authorized,settle,expire});
}
export {schema,createPassStore};
