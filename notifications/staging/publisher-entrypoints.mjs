// Cloudflare-only named RPC entrypoint; default signed HTTP handler unchanged.
import {WorkerEntrypoint} from 'cloudflare:workers';
import {createRecoveryBinding} from './publication-recovery-binding.mjs';
export {default} from './publisher-status-worker.mjs';
const recovery=createRecoveryBinding();
export class PublicationRecovery extends WorkerEntrypoint {
 async recoverPending(scheduledTime){return recovery.recoverPending(scheduledTime,this.env)}
}
