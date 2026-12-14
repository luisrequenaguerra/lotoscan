// One atomic D1 batch, no persistent synthetic checkpoint, no real tickets,
// no publication reads and no push. Refuse non-empty publication state.
function createPublicationDbSmoke(randomId,nowSeconds){
 return async function smoke(db){
  const guard=await db.prepare("SELECT environment FROM notification_test_guard WHERE id=1").first();
  if(guard?.environment!=='lotoscan-notifications-staging-v1')throw Error('staging guard missing');
  const ids=[randomId(),randomId(),randomId(),randomId()];
  if(ids.some(x=>typeof x!=='string'||!/^[a-f0-9]{32}$/.test(x))||new Set(ids).size!==4)throw Error('invalid fixture identity');
  const [a,b,c]=ids.slice(0,3).map(x=>'f1f1f1f1'+x),token=ids[3],now=nowSeconds();
  if(!Number.isSafeInteger(now)||now<0||now>Number.MAX_SAFE_INTEGER-1000)throw Error('invalid clock');
  const key='EDMS:2026-12-14',drawId='1331501347';
  const event=release=>JSON.stringify([{key,kind:'new',draft:{v:1,release,code:'EDMS',date:'2026-12-14',drawId,round:null,season:null,digest:'d'.repeat(64),supplementDigest:null}}]);
  const blocked=JSON.stringify([{key:'LOTU:2026-12-13',drawId:'1331503077',reason:'result_quality'}]);
  const q=(s,...args)=>db.prepare(s).bind(...args),queries=[];
  // A pre-existing checkpoint or any publication row aborts the transaction.
  // Never delete, reset or overwrite a genuine checkpoint.
  queries.push(q("INSERT INTO publication_checkpoint(id,release) SELECT CASE WHEN EXISTS(SELECT 1 FROM publication_batches) OR EXISTS(SELECT 1 FROM publication_jobs) OR EXISTS(SELECT 1 FROM publication_replacements) OR NOT EXISTS(SELECT 1 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1') THEN 2 ELSE 1 END,?",a));
  queries.push(q("INSERT INTO publication_batches(release,base_release,created_at,events_json,blocked_json) VALUES(?,?,?,?,?)",b,a,now,event(b),blocked));
  queries.push(q("SELECT count(*) n FROM publication_jobs WHERE release=? AND draw_key=? AND state='queued'",b,key));
  queries.push(q("UPDATE publication_jobs SET state='leased',lease_token=?,lease_until=?,attempts=attempts+1 WHERE release=? AND draw_key=? AND state='queued' RETURNING attempts",token,now+120,b,key));
  queries.push(q("UPDATE publication_jobs SET state='queued',lease_token=NULL,lease_until=NULL,available_at=?,last_error='publication' WHERE release=? AND draw_key=? AND state='leased' AND lease_token=? AND lease_until>? RETURNING available_at",now+30,b,key,token,now));
  queries.push(q("INSERT INTO publication_replacements(old_release,new_release,base_release,created_at,events_json,blocked_json) VALUES(?,?,?,?,?,?) RETURNING new_release",b,c,a,now+30,event(c),blocked));
  queries.push(q("SELECT (SELECT superseded_by FROM publication_batches WHERE release=?) AS successor,(SELECT release FROM publication_checkpoint WHERE id=1) AS baseline,(SELECT count(*) FROM publication_jobs WHERE release=? AND state='queued') AS new_jobs",b,c));
  queries.push(q("UPDATE publication_jobs SET state='done' WHERE release=? AND state='queued' RETURNING draw_key",c));
  queries.push(q("UPDATE publication_batches SET state='done' WHERE release=? AND superseded_by IS NULL RETURNING release",c));
  queries.push(q("SELECT release FROM publication_checkpoint WHERE id=1"));
  queries.push(q("DELETE FROM publication_replacements WHERE old_release=? AND new_release=?",b,c));
  queries.push(q("DELETE FROM publication_batches WHERE release IN (?,?) AND base_release=?",b,c,a));
  queries.push(q("DELETE FROM publication_checkpoint WHERE id=1 AND release=?",c));
  queries.push(q("SELECT (SELECT count(*) FROM publication_checkpoint)+(SELECT count(*) FROM publication_batches)+(SELECT count(*) FROM publication_jobs)+(SELECT count(*) FROM publication_replacements) AS n"));
  const out=await db.batch(queries);
  if(!Array.isArray(out)||out.length!==queries.length||out.some(r=>r?.success!==true))throw Error('publication smoke batch failed');
  const row=i=>out[i].results?.[0],x=row(6);
  const checks={jobCreated:row(2)?.n===1,lease:row(3)?.attempts===1,retry:row(4)?.available_at===now+30,replacement:row(5)?.new_release===c&&x?.successor===c&&x?.baseline===a&&x?.new_jobs===1,completed:row(7)?.draw_key===key&&row(8)?.release===c,checkpoint:row(9)?.release===c,cleanup:row(13)?.n===0};
  return {ok:Object.values(checks).every(Boolean),checks};
 };
}
export {createPublicationDbSmoke};
