// Cloudflare-only named RPC entrypoint; default signed HTTP handler unchanged.
import {WorkerEntrypoint} from 'cloudflare:workers';
import {createPublicationCursor} from './publication-cursor.mjs';
import {createRecoveryBinding} from './publication-recovery-binding.mjs';
export {default} from './publisher-status-worker.mjs';
const recovery=createRecoveryBinding(),cursor=createPublicationCursor();
export class PublicationRecovery extends WorkerEntrypoint {
 async recoverPending(scheduledTime){return recovery.recoverPending(scheduledTime,this.env)}
 async deliverPending(scheduledTime){return recovery.deliverPending(scheduledTime,this.env)}
 async observePublication(scheduledTime){return cursor.observe(scheduledTime,this.env)}
}
