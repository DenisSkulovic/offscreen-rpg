/** Executable entry. Owns signals and the process exit. */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createWorkerBootstrap } from './bootstrap.js';
import { createDiagnostics } from './diagnostics.js';
import { createHealthServer } from './health/server.js';
import { startTemporalProbeRole } from './roles/temporal-probe/index.js';

export async function main(): Promise<number> {
  const diagnostics = createDiagnostics({ write: (line) => void process.stderr.write(line) });
  const bootstrap = createWorkerBootstrap({
    env: process.env,
    diagnostics,
    createHealthServer: (probe, host, port) => createHealthServer(probe, host, port),
    startRole: (config, signal) => startTemporalProbeRole(config, signal),
    signals: {
      on: (signal, listener) => void process.on(signal, listener),
      off: (signal, listener) => void process.off(signal, listener),
    },
    timers: {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
    },
  });
  return bootstrap.run();
}

const entry = process.argv[1];
if (entry !== undefined && realpathSync(entry) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    () => process.exit(1),
  );
}