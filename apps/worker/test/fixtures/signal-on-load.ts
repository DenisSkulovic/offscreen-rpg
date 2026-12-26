// Preloaded into a Worker that a case starts (`--import`): that process sends itself a signal at
// the moment it loads each wiring, earlier than any case could time it from outside.
import { registerHooks } from 'node:module';

const signals = [
  ['/dist/worker.module.js', 'SIGTERM'],
  ['/dist/hosting.module.js', 'SIGINT'],
] as const;

registerHooks({
  load(url, context, nextLoad) {
    for (const [wiring, signal] of signals) {
      if (url.endsWith(wiring)) {
        process.kill(process.pid, signal);
      }
    }
    return nextLoad(url, context);
  },
});
