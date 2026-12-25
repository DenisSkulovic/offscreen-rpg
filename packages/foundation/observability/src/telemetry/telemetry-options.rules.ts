import type { TelemetryOptions } from './telemetry.types.js';

/**
 * `undefined` while telemetry is not enabled; otherwise what it starts with. An enabled but
 * unacceptable configuration throws.
 */
export function decideTelemetry(
  options: Pick<TelemetryOptions, 'enabled' | 'endpoint' | 'sampleRatio'>,
): { readonly origin: string; readonly ratio: number } | undefined {
  if (options.enabled !== true) {
    return undefined;
  }
  return {
    origin: readEndpointOrigin(options.endpoint),
    ratio: readSampleRatio(options.sampleRatio),
  };
}

/** The endpoint's origin; a missing or non-HTTP endpoint is refused without echoing it. */
function readEndpointOrigin(configured: string | undefined): string {
  if (configured === undefined || configured === '') {
    throw new Error('Telemetry is enabled without an endpoint.');
  }
  let endpoint: URL;
  try {
    endpoint = new URL(configured);
  } catch {
    throw new Error('Telemetry endpoint is not a valid URL.');
  }
  if (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:') {
    throw new Error('Telemetry endpoint must be http or https.');
  }
  return endpoint.origin;
}

/** The sample ratio, every trace when none is given. */
function readSampleRatio(configured: number | undefined): number {
  const ratio = configured ?? 1;
  if (!(ratio >= 0 && ratio <= 1)) {
    throw new Error('Telemetry sample ratio must be within 0..1.');
  }
  return ratio;
}
