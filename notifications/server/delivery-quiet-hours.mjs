// Opt-in server-side quiet window for the Spanish launch. Publication and
// reconciliation continue; only new personal delivery attempts are paused.
// Europe/Madrid handles DST. Per-user timezone/preferences are future work.
// Existing provider-accepted pushes cannot be recalled.
let formatter;
function isDeliveryQuiet(env,now){
 if(env?.NOTIFICATIONS_DELIVERY_QUIET_HOURS!=='1')return false;
 if(!Number.isSafeInteger(now)||now<0||now>253402300799)throw Error('quiet hours clock');
 formatter??=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',hour:'2-digit',hourCycle:'h23'});
 const hour=Number(formatter.formatToParts(new Date(now*1000)).find(p=>p.type==='hour')?.value);
 if(!Number.isInteger(hour)||hour<0||hour>23)throw Error('quiet hours timezone');
 return hour<8;
}
export {isDeliveryQuiet};
