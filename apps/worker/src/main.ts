// Generic bounded Worker host: one role per process; the role's package owns the work.
import { createWorkerHost } from './worker.module.js';

await createWorkerHost((code) => process.exit(code)).startProcess(process.env);
