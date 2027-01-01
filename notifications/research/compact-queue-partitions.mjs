// LAB ONLY. Four fixed owner partitions. Ordinary receipts, passes and
// expired leases for the same installation always use the same partition.
// Never change partition count while a chain is running.
const count=4;
const expression=owner=>"(instr('0123456789abcdef',substr("+owner+",-1,1))-1)%4";
function partitionOf(owner){
 if(typeof owner!=='string'||!/^[a-f0-9]{32}$/.test(owner))throw Error('partition owner');
 return parseInt(owner.at(-1),16)%count;
}
function partitionFilter(partition,owner){
 if(!Number.isInteger(partition)||partition<0||partition>=count||!['owner','p.owner'].includes(owner))throw Error('partition');
 return ' AND '+expression(owner)+'='+partition;
}
// Additive test indexes; their D1 write cost is NOT yet measured.
// The partition equality precedes the existing ordered availability/lease keys.
const partitionSchema=`
CREATE INDEX lab_partition_due ON lab_owner_draw(draw_key,${expression('owner')},available_at,owner)
 WHERE state IN('pending','prepared') AND attempts<4;
CREATE INDEX lab_partition_pass ON lab_pass(dependencies,${expression('owner')},available_at,owner,ticket_id)
 WHERE state='pending' AND attempts<4;
CREATE INDEX lab_partition_mixed_expiry ON lab_mixed_jobs(${expression('owner')},lease_until,owner);
CREATE INDEX lab_partition_direct_expiry ON lab_owner_draw(${expression('owner')},lease_until,owner,lease)
 WHERE state='dispatching';
`;
export {count,partitionOf,partitionFilter,partitionSchema};
