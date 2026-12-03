/** Executable entry. Owns signals and the process exit. */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDiagnostics } from './diagnostics.js';
import { createDaemon } from './runtime/daemon.js';
import { createHealthServer } from './runtime/health.js';

export async function main(): Promise<number> {
  const diagnostics = createDiagnostics({ write: (line) => void process.stderr.write(line) });
  const daemon = createDaemon({
    env: process.env,
    diagnostics,
    createHealthServer: (probe) => createHealthServer(probe),
    signals: {
      on: (signal, listener) => void process.on(signal, listener),
      off: (signal, listener) => void process.off(signal, listener),
    },
    timers: {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
    },
  });
  return daemon.run();
}

const entry = process.argv[1];
if (entry !== undefined && realpathSync(entry) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    () => process.exit(1),
  );
}