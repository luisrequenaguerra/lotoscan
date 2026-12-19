// Named Cloudflare service binding; no public RPC route or new cron.
import {WorkerEntrypoint} from 'cloudflare:workers';
import worker from './worker.mjs';
import {createSchedulerRecovery} from './scheduler-recovery.mjs';
export default worker;
export class ProductionRecovery extends WorkerEntrypoint {
 async cycle(slot){return createSchedulerRecovery({env:this.env}).cycle(slot)}
}
