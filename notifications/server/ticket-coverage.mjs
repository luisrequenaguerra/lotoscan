// Conservative server-side coverage check. It does not extend consent or
// provider expiry. UTC end of draw day is later than Spanish local midnight.
const day=86400;
function requiredCoverage(drawDates,now){
 if(!Number.isSafeInteger(now)||now<0||now>Number.MAX_SAFE_INTEGER-4*day||!Array.isArray(drawDates)||!drawDates.length||drawDates.length>31)return null;
 let through=now+day;
 for(const date of drawDates){
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
  const ms=Date.parse(date+'T00:00:00Z');
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==date)return null;
  through=Math.max(through,ms/1000+4*day); // end of draw day + 3 days grace
 }
 return through;
}
export {requiredCoverage};
