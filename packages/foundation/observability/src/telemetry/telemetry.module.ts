import { NodeSdkClient } from './node-sdk.client.js';
import { decideTelemetry } from './telemetry-options.rules.js';
import type { Telemetry, TelemetryOptions } from './telemetry.types.js';

export type { ReadableSpan } from '@opentelemetry/sdk-trace-base';
export type { Telemetry, TelemetryOptions } from './telemetry.types.js';

const NOOP: Telemetry = { shutdown: () => Promise.resolve() };

/**
 * Starts the one OpenTelemetry Node SDK for this process. Call before the first
 * import of Pino or a framework (it registers the ESM import hook that instrumentation needs). Disabled or endpoint-less configuration starts
 * nothing; an enabled but invalid configuration throws without echoing values.
 * Backend outage loses telemetry and never affects the application.
 */
export function startTelemetry(options: TelemetryOptions): Telemetry {
  const target = decideTelemetry(options);
  return target
    ? new NodeSdkClient(options, target.origin, target.ratio).start()
    : NOOP;
}
