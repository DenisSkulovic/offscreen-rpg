// What the Vitest command clears when a test file ends, because the next file runs in the same
// process (CFG-45).
import { afterAll, vi } from 'vitest';

/** Where `@opentelemetry/api` 1.x keeps what a process registered with it. */
const TELEMETRY = Symbol.for('opentelemetry.js.api.1');

afterAll(() => {
  vi.resetModules();
  Reflect.deleteProperty(globalThis, TELEMETRY);
});
