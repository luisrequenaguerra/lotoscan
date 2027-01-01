// Four stable delivery lanes. The existing publication checkpoint remains global.
function deliveryPartitions(env={}){
 const raw=env.NOTIFICATIONS_DELIVERY_PARTITIONS??'1';
 if(raw!=='1'&&(raw!=='4'||env.NOTIFICATIONS_CAPACITY_PROFILE!=='paid'||env.NOTIFICATIONS_PUBLICATION_WAKE_ENABLED!=='1'))throw Error('delivery partition configuration');
 return Number(raw);
}
function assertPartition(p){
 if(p!==null&&(!Number.isInteger(p)||p<0||p>3))throw Error('delivery partition');
 return p;
}
function partitionPredicate(column,p){
 assertPartition(p);
 if(!['n.installation_id','d.installation_id','installation_id'].includes(column))throw Error('partition column');
 return p===null?'':" AND ((instr('0123456789abcdef',substr("+column+",-1,1))-1) % 4)="+p;
}
function partitionOf(id){
 if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))throw Error('installation id');
 return parseInt(id.slice(-1),16)%4;
}
export {deliveryPartitions,assertPartition,partitionPredicate,partitionOf};
