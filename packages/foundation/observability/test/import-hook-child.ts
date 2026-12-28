// One application process for the import hook's specification test, run by Node itself: starts
// telemetry, imports one ES module that an instrumentation names and one that none names, and
// prints which of the two the hook wrapped.
import { registerHooks } from 'node:module';
import { startTelemetry } from '../dist/src/telemetry/telemetry.module.js';

const telemetry = startTelemetry({
  serviceName: 'probe-service',
  enabled: true,
  endpoint: 'http://127.0.0.1:9',
  postgres: true,
});
const wrapped: string[] = [];
// Registered after the telemetry, so it sees what the import hook below it resolved to: a wrapped
// module is answered with its wrapper, marked `iitm` in the address.
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    if (new URL(resolved.url).searchParams.has('iitm')) {
      wrapped.push(specifier);
    }
    return resolved;
  },
});
await import('pg');
await import('zod');
process.stdout.write(JSON.stringify(wrapped));
await telemetry.shutdown();
