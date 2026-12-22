// Generic bounded Worker host: one role per process; the role's package owns the work.
import { startWorker } from './start-worker.js';

await startWorker(process.env, (code) => process.exit(code));
