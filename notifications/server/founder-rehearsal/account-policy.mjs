// Rehearsal only. The caller must pass an authenticated, stable account ID.
// No client-supplied platform or purchase claim can allocate a founder slot.
function createAccountFounderPolicy(db){
 async function activate(accountId){
  if(typeof accountId!=='string'||!/^[a-f0-9]{32}$/.test(accountId))throw Error('account identity');
  const r=await db.prepare(`INSERT INTO founder_account_entitlements(account_id,founder_number)
   SELECT ?,CASE WHEN mode='founder_window' AND issued<10000 THEN issued+1 ELSE NULL END
   FROM founder_account_policy WHERE id=1
   ON CONFLICT(account_id) DO NOTHING RETURNING founder_number`).bind(accountId).all();
  if(r?.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('account grant');
  const row=r.results[0]??await db.prepare('SELECT founder_number FROM founder_account_entitlements WHERE account_id=?').bind(accountId).first();
  if(!row||row.founder_number!==null&&(!Number.isInteger(row.founder_number)||row.founder_number<1||row.founder_number>10000))throw Error('account entitlement unavailable');
  return row.founder_number===null?{state:'purchase_required'}:{state:'founder',number:row.founder_number};
 }
 return Object.freeze({activate});
}
export {createAccountFounderPolicy};
