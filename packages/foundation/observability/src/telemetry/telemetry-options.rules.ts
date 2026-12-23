/** The endpoint's origin; a missing or non-HTTP endpoint is refused without echoing it. */
export function readEndpointOrigin(configured: string | undefined): string {
  if (!configured) {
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
export function readSampleRatio(configured: number | undefined): number {
  const ratio = configured ?? 1;
  if (!(ratio >= 0 && ratio <= 1)) {
    throw new Error('Telemetry sample ratio must be within 0..1.');
  }
  return ratio;
}
