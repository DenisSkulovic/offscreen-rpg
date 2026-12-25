// What the Vitest command clears when a test file ends, because the next file runs in the same
// process (CFG-45).
import { afterAll, vi } from 'vitest';

/** Where `@opentelemetry/api` 1.x keeps what a process registered with it. */
const REGISTERED = Symbol.for('opentelemetry.js.api.1');

/** Tracers already handed out ask this object for the real one, so it must forget it too. */
interface TracerProxy {
  setDelegate: (provider: undefined) => void;
}
function isTracerProxy(value: unknown): value is TracerProxy {
  return typeof value === 'object' && value !== null && 'setDelegate' in value;
}

function forgetTelemetry(): void {
  const registered: unknown = Reflect.get(globalThis, REGISTERED);
  if (typeof registered !== 'object' || registered === null) {
    return;
  }
  const tracers: unknown = Reflect.get(registered, 'trace');
  if (isTracerProxy(tracers)) {
    tracers.setDelegate(undefined);
  }
  Reflect.deleteProperty(globalThis, REGISTERED);
}

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  forgetTelemetry();
  vi.resetModules();
});
