/** Executable entry. Owns Runtime installation, signals and the process exit. */
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTemporalHost } from '@offscreen/temporal-runtime';
import { Runtime } from '@temporalio/worker';
import { createDiagnostics } from './diagnostics.js';
import { createDaemon } from './runtime/daemon.js';
import { createHealthServer } from './runtime/health.js';

export async function main(): Promise<number> {
  const diagnostics = createDiagnostics({ write: (line) => void process.stderr.write(line) });
  const daemon = createDaemon({
    env: process.env,
    distDir: path.dirname(fileURLToPath(import.meta.url)),
    diagnostics,
    openHost: (options) => openTemporalHost(options),
    // Single signal owner: the SDK installs no signal handlers of its own.
    installRuntime: (logger) => void Runtime.install({ logger, shutdownSignals: [] }),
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
