// Generic bounded Worker host: the roles its settings name; a role's package owns the work. It
// listens for the signals before it loads anything else: the first process of a container does not hear
// what nobody handles. Hence the one static import, of a file that imports nothing.
import { StopState } from './host/stop.state.js';

const stop = new StopState();
// The listeners stay until the exit, so a second signal does not end the process early.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => void stop.request());
}

const { createWorkerHost } = await import('./worker.module.js');
await createWorkerHost((code) => process.exit(code)).startProcess(
  process.env,
  stop,
);
