import { acquireLive } from './acquire.js';
import { parseJson, sendOnce, type Sent } from './http.js';
import {
  checkModelAndPrice,
  checkRequestId,
  isRequestId,
  prepareJob,
} from './request.js';
import type {
  CallOptions,
  ChargeEvidence,
  FalGeneratorConfig,
  ImageGenerator,
  PreparedImageJob,
  ProviderImage,
  ResultOutcome,
  StatusOutcome,
  SubmitOutcome,
} from './types.js';

// fal's documented queue API over plain HTTP: submit to the full endpoint id; status and result
// live under the app (`owner/alias`) only.
const QUEUE = 'https://queue.fal.run';
const OUTPUT_EXPIRY_SECONDS = 3600;
const RESPONSE_MAX_BYTES = 256 * 1024;
const BILLABLE_UNITS = /^\d{1,20}(?:\.\d{1,12})?$/u;
const ERROR_TYPE = /^[a-z][a-z0-9_]{0,63}$/u;

/** PIX-23: no provider retry, no fallback endpoint, no stored payload, private expiring output. */
const SUBMIT_HEADERS = {
  'content-type': 'application/json',
  'x-fal-no-retry': '1',
  'x-app-fal-disable-fallback': 'true',
  'x-fal-store-io': '0',
  'x-fal-object-lifecycle-preference': JSON.stringify({
    expiration_duration_seconds: OUTPUT_EXPIRY_SECONDS,
    initial_acl: { default: 'forbid' },
  }),
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;
}

function succeeded(sent: Sent & { kind: 'response' }): boolean {
  return sent.status >= 200 && sent.status < 300;
}

/** PIX-11: fal reports no per-request billed amount, so a live charge is never exact. */
function unresolved(requestId: string, sent?: Sent): ChargeEvidence {
  const units =
    sent?.kind === 'response' ? sent.headers.get('x-fal-billable-units') : null;
  return units !== null && BILLABLE_UNITS.test(units)
    ? { state: 'unresolved', effectId: requestId, billableUnits: units }
    : { state: 'unresolved', effectId: requestId };
}

/** One image entry with an https URL, or nothing. */
function parseImageEntry(raw: unknown): ProviderImage | undefined {
  if (!isRecord(raw) || typeof raw.url !== 'string' || !URL.canParse(raw.url)) {
    return undefined;
  }
  if (new URL(raw.url).protocol !== 'https:') {
    return undefined;
  }
  const width = positiveInteger(raw.width);
  const height = positiveInteger(raw.height);
  return {
    url: raw.url,
    ...(typeof raw.content_type === 'string'
      ? { contentType: raw.content_type }
      : {}),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
  };
}

/** PIX-10: exactly one image with an https URL, or nothing. */
function parseImage(
  data: unknown,
): { image: ProviderImage; flagged: boolean } | undefined {
  const images: unknown = isRecord(data) ? data.images : undefined;
  if (!isRecord(data) || !Array.isArray(images) || images.length !== 1) {
    return undefined;
  }
  const image = parseImageEntry(images[0]);
  if (image === undefined) {
    return undefined;
  }
  const flags = data.has_nsfw_concepts;
  return { image, flagged: Array.isArray(flags) && flags[0] === true };
}

function signalOption(signal: AbortSignal | undefined): {
  signal?: AbortSignal;
} {
  return signal === undefined ? {} : { signal };
}

interface Wire {
  readonly base: typeof fetch;
  readonly authorization: { readonly authorization: string };
  readonly model: string;
  readonly requests: string;
}

function read(wire: Wire, url: string, signal: AbortSignal | undefined) {
  return sendOnce(wire.base, {
    method: 'GET',
    url,
    headers: wire.authorization,
    maxBytes: RESPONSE_MAX_BYTES,
    ...signalOption(signal),
  });
}

async function submitJob(
  wire: Wire,
  job: PreparedImageJob,
  { permit, signal }: Parameters<ImageGenerator['submit']>[1],
): Promise<SubmitOutcome> {
  if (signal?.aborted === true) {
    return { kind: 'not_sent', reason: 'aborted' };
  }
  // Only `true` permits: the port's declared type is not trusted at run time (PIX-6).
  const allowed: unknown = permit(job.body);
  if (allowed !== true) {
    return { kind: 'not_sent', reason: 'permit_refused' };
  }
  const sent = await sendOnce(wire.base, {
    method: 'POST',
    url: `${QUEUE}/${wire.model}`,
    headers: { ...wire.authorization, ...SUBMIT_HEADERS },
    body: job.body,
    maxBytes: RESPONSE_MAX_BYTES,
    ...signalOption(signal),
  });
  if (sent.kind === 'failed') {
    return { kind: 'unknown', reason: sent.reason };
  }
  const body = parseJson(sent.bytes);
  const requestId = isRecord(body) ? body.request_id : undefined;
  if (succeeded(sent)) {
    return isRequestId(requestId)
      ? { kind: 'accepted', requestId }
      : { kind: 'unknown', reason: 'malformed' };
  }
  const named = sent.headers.get('x-fal-request-id');
  return isRequestId(named)
    ? { kind: 'unknown', reason: 'http_status', requestId: named }
    : { kind: 'unknown', reason: 'http_status' };
}

/** The status of a request whose status document was read successfully. */
function statusOfBody(
  body: Record<string, unknown>,
  requestId: string,
): StatusOutcome {
  if (body.status === 'IN_QUEUE') {
    return { kind: 'queued' };
  }
  if (body.status === 'IN_PROGRESS') {
    return { kind: 'running' };
  }
  if (body.status !== 'COMPLETED') {
    return { kind: 'unavailable', reason: 'malformed' };
  }
  if (body.error === undefined || body.error === null) {
    return { kind: 'completed' };
  }
  const type = body.error_type;
  return {
    kind: 'failed',
    errorType:
      typeof type === 'string' && ERROR_TYPE.test(type) ? type : 'unrecognized',
    charge: unresolved(requestId),
  };
}

async function requestStatus(
  wire: Wire,
  requestId: string,
  options: CallOptions,
): Promise<StatusOutcome> {
  checkRequestId(requestId);
  const sent = await read(
    wire,
    `${wire.requests}/${requestId}/status`,
    options.signal,
  );
  if (sent.kind === 'failed') {
    return { kind: 'unavailable', reason: sent.reason };
  }
  if (sent.status === 404) {
    return { kind: 'not_found' };
  }
  const body = parseJson(sent.bytes);
  if (!succeeded(sent) || !isRecord(body)) {
    return { kind: 'unavailable', reason: 'http_status' };
  }
  return statusOfBody(body, requestId);
}

async function requestResult(
  wire: Wire,
  requestId: string,
  options: CallOptions,
): Promise<ResultOutcome> {
  checkRequestId(requestId);
  const sent = await read(
    wire,
    `${wire.requests}/${requestId}`,
    options.signal,
  );
  if (sent.kind === 'failed') {
    return { kind: 'unavailable', reason: sent.reason };
  }
  if (sent.status === 404) {
    return { kind: 'expired' };
  }
  if (!succeeded(sent)) {
    return { kind: 'unavailable', reason: 'http_status' };
  }
  const parsed = parseImage(parseJson(sent.bytes));
  const charge = unresolved(requestId, sent);
  return parsed === undefined
    ? { kind: 'invalid', charge }
    : { kind: 'succeeded', ...parsed, charge };
}

/** The live generator over fal's documented queue HTTP API (PIX-1 to PIX-14, PIX-23). */
export function createFalGenerator(config: FalGeneratorConfig): ImageGenerator {
  if (typeof config.credentials !== 'string' || config.credentials === '') {
    throw new TypeError('fal credentials are empty');
  }
  checkModelAndPrice(config.model, config.unitPriceMicrousd);
  const { model, credentials, unitPriceMicrousd } = config;
  const base = config.fetch ?? globalThis.fetch;
  const wire: Wire = {
    base,
    authorization: { authorization: `Key ${credentials}` },
    model,
    requests: `${QUEUE}/${model.split('/').slice(0, 2).join('/')}/requests`,
  };

  return {
    supplier: 'fal',
    model,
    prepare: (request) => prepareJob(request, unitPriceMicrousd),
    submit: (job, options) => submitJob(wire, job, options),
    status: (requestId, options = {}) =>
      requestStatus(wire, requestId, options),
    result: (requestId, options = {}) =>
      requestResult(wire, requestId, options),
    acquire: (image, expected, options) =>
      acquireLive({ base, credentials }, image, expected, options),
  };
}
