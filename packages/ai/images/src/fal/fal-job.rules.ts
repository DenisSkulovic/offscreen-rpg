import type {
  ChargeEvidence,
  FalGeneratorConfig,
  ProviderImage,
  ResultOutcome,
  StatusOutcome,
  SubmitOutcome,
} from '../image-job/image-generator.types.js';
import { checkModelAndPrice, isRequestId } from '../image-job/request.rules.js';
import { isRecord, parseJson } from './http-body.mapper.js';
import type { Sent } from './http.types.js';

const BILLABLE_UNITS = /^\d{1,20}(?:\.\d{1,12})?$/u;
const ERROR_TYPE = /^[a-z][a-z0-9_]{0,63}$/u;

/** PIX-1: what a live generator needs before it can send anything. */
export function requireFalConfig(config: FalGeneratorConfig): void {
  if (typeof config.credentials !== 'string' || config.credentials === '') {
    throw new TypeError('fal credentials are empty');
  }
  checkModelAndPrice(config.model, config.unitPriceMicrousd);
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;
}

function isSuccess(sent: Sent & { kind: 'response' }): boolean {
  return sent.status >= 200 && sent.status < 300;
}

/** PIX-11: no answer of fal's queue states a job's cost, so a live charge is never exact. */
function unresolved(requestId: string, sent?: Sent): ChargeEvidence {
  const units =
    sent?.kind === 'response' ? sent.headers.get('x-fal-billable-units') : null;
  return units !== null && BILLABLE_UNITS.test(units)
    ? { state: 'unresolved', effectId: requestId, billableUnits: units }
    : { state: 'unresolved', effectId: requestId };
}

/** PIX-45: whether a status refuses the request itself; 408 and 429 are about the moment. */
export const readRefusal = (status: number): { readonly lasting?: true } =>
  status >= 400 && status < 500 && status !== 408 && status !== 429
    ? { lasting: true }
    : {};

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

/** PIX-8, PIX-42: once sent, a submission is accepted or unknown, never `not_sent`. */
export function readSubmitResponse(sent: Sent): SubmitOutcome {
  if (sent.kind === 'failed') {
    return { kind: 'unknown', reason: sent.reason };
  }
  if (isSuccess(sent)) {
    const body = parseJson(sent.bytes);
    const requestId = isRecord(body) ? body.request_id : undefined;
    return isRequestId(requestId)
      ? { kind: 'accepted', requestId }
      : { kind: 'unknown', reason: 'malformed' };
  }
  const named = sent.headers.get('x-fal-request-id');
  return isRequestId(named)
    ? { kind: 'unknown', reason: 'http_status', requestId: named }
    : { kind: 'unknown', reason: 'http_status' };
}

/** PIX-9. */
export function readStatusResponse(
  sent: Sent,
  requestId: string,
): StatusOutcome {
  if (sent.kind === 'failed') {
    return { kind: 'unavailable', reason: sent.reason };
  }
  if (sent.status === 404) {
    return { kind: 'not_found' };
  }
  const body = parseJson(sent.bytes);
  return isSuccess(sent) && isRecord(body)
    ? statusOfBody(body, requestId)
    : { kind: 'unavailable', reason: 'http_status' };
}

/** PIX-10. */
export function readResultResponse(
  sent: Sent,
  requestId: string,
): ResultOutcome {
  if (sent.kind === 'failed') {
    return { kind: 'unavailable', reason: sent.reason };
  }
  if (sent.status === 404) {
    return { kind: 'expired' };
  }
  if (!isSuccess(sent)) {
    return {
      kind: 'unavailable',
      reason: 'http_status',
      ...readRefusal(sent.status),
    };
  }
  const parsed = parseImage(parseJson(sent.bytes));
  const charge = unresolved(requestId, sent);
  return parsed === undefined
    ? { kind: 'invalid', charge }
    : { kind: 'succeeded', ...parsed, charge };
}
