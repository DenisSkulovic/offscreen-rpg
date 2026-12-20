import { ApiError, createFalClient } from '@fal-ai/client';
import { acquireLive } from './acquire.js';
import {
  guardedFetch,
  type GuardRecord,
  type GuardRules,
} from './guarded-fetch.js';
import {
  checkModelAndPrice,
  checkRequestId,
  isRequestId,
  prepareJob,
} from './request.js';
import type {
  ChargeEvidence,
  FalGeneratorConfig,
  ImageGenerator,
  ProviderImage,
  ResultOutcome,
  StatusOutcome,
  SubmitOutcome,
} from './types.js';

const QUEUE = 'https://queue.fal.run';
const OUTPUT_EXPIRY_SECONDS = 3600;

/** PIX-7: no provider retry, no fallback endpoint, no stored payload, output expires. */
const SUBMIT_HEADERS = {
  'x-fal-no-retry': '1',
  'x-app-fal-disable-fallback': 'true',
  'x-fal-store-io': '0',
  'x-fal-object-lifecycle-preference': JSON.stringify({
    expiration_duration_seconds: OUTPUT_EXPIRY_SECONDS,
  }),
};

const ERROR_TYPE = /^[a-z][a-z0-9_]{0,63}$/u;

/** The client's abort option, present only when there is a signal. */
function abortOption(signal: AbortSignal | undefined): {
  abortSignal?: AbortSignal;
} {
  return signal === undefined ? {} : { abortSignal: signal };
}

function signalRule(signal: AbortSignal | undefined): { signal?: AbortSignal } {
  return signal === undefined ? {} : { signal };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function statusCode(error: unknown, record: GuardRecord): number | undefined {
  return error instanceof ApiError ? error.status : record.status;
}

/** PIX-11: fal reports no per-request billed amount, so a live charge is never exact. */
function unresolved(requestId: string, record: GuardRecord): ChargeEvidence {
  return record.billableUnits === undefined
    ? { state: 'unresolved', effectId: requestId }
    : {
        state: 'unresolved',
        effectId: requestId,
        billableUnits: record.billableUnits,
      };
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;
}

/** PIX-10: exactly one image with an https URL, or nothing. */
function parseImage(
  data: unknown,
): { image: ProviderImage; flagged: boolean } | undefined {
  if (
    !isRecord(data) ||
    !Array.isArray(data.images) ||
    data.images.length !== 1
  ) {
    return undefined;
  }
  const [raw] = data.images as unknown[];
  if (!isRecord(raw) || typeof raw.url !== 'string' || !URL.canParse(raw.url)) {
    return undefined;
  }
  if (new URL(raw.url).protocol !== 'https:') {
    return undefined;
  }
  const flags = data.has_nsfw_concepts;
  const width = positiveInteger(raw.width);
  const height = positiveInteger(raw.height);
  const image: ProviderImage = {
    url: raw.url,
    ...(typeof raw.content_type === 'string'
      ? { contentType: raw.content_type }
      : {}),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
  };
  return { image, flagged: Array.isArray(flags) && flags[0] === true };
}

/** The live generator over fal's queue and its official client (PIX-1 to PIX-14). */
export function createFalGenerator(config: FalGeneratorConfig): ImageGenerator {
  if (typeof config.credentials !== 'string' || config.credentials === '') {
    throw new TypeError('fal credentials are empty');
  }
  checkModelAndPrice(config.model, config.unitPriceMicrousd);
  const { model, credentials, unitPriceMicrousd } = config;
  const base = config.fetch ?? globalThis.fetch;
  // Status and result live under the app (`owner/alias`), not the full endpoint id.
  const requests = `${QUEUE}/${model.split('/').slice(0, 2).join('/')}/requests`;

  /** A client whose every request goes through one call's guard. */
  const guarded = (rules: GuardRules) => {
    const guard = guardedFetch(base, rules);
    const client = createFalClient({
      credentials,
      fetch: guard.fetch,
      suppressLocalCredentialsWarning: true,
    });
    return { client, record: guard.record };
  };

  return {
    supplier: 'fal',
    model,
    prepare: (request) => prepareJob(request, unitPriceMicrousd),

    async submit(job, { permit, signal }): Promise<SubmitOutcome> {
      const { client, record } = guarded({
        method: 'POST',
        url: `${QUEUE}/${model}`,
        body: job.body,
        permit,
        ...signalRule(signal),
      });
      const input: unknown = JSON.parse(job.body);
      if (!isRecord(input)) {
        throw new TypeError('the prepared job is not a request object');
      }
      let accepted: unknown;
      try {
        accepted = await client.queue.submit(model, {
          input,
          headers: SUBMIT_HEADERS,
          ...abortOption(signal),
        });
      } catch {
        if (!record.sent) {
          return { kind: 'not_sent', reason: record.notSent ?? 'refused' };
        }
        // Once sent, the guard refuses only a later request; the sent one decides the outcome.
        const reason =
          record.failure === undefined || record.failure === 'refused'
            ? 'http_status'
            : record.failure;
        return isRequestId(record.requestId)
          ? { kind: 'unknown', reason, requestId: record.requestId }
          : { kind: 'unknown', reason };
      }
      const requestId = isRecord(accepted) ? accepted.request_id : undefined;
      return isRequestId(requestId)
        ? { kind: 'accepted', requestId }
        : { kind: 'unknown', reason: 'malformed' };
    },

    async status(requestId, options = {}): Promise<StatusOutcome> {
      checkRequestId(requestId);
      const { client, record } = guarded({
        method: 'GET',
        url: `${requests}/${requestId}/status`,
        ...signalRule(options.signal),
      });
      let body: unknown;
      try {
        body = await client.queue.status(model, {
          requestId,
          logs: false,
          ...abortOption(options.signal),
        });
      } catch (error) {
        return statusCode(error, record) === 404 && record.failure === undefined
          ? { kind: 'not_found' }
          : { kind: 'unavailable', reason: record.failure ?? 'http_status' };
      }
      const state = isRecord(body) ? body.status : undefined;
      if (state === 'IN_QUEUE') {
        return { kind: 'queued' };
      }
      if (state === 'IN_PROGRESS') {
        return { kind: 'running' };
      }
      if (state !== 'COMPLETED' || !isRecord(body)) {
        return { kind: 'unavailable', reason: 'malformed' };
      }
      if (body.error === undefined || body.error === null) {
        return { kind: 'completed' };
      }
      const type = body.error_type;
      return {
        kind: 'failed',
        errorType:
          typeof type === 'string' && ERROR_TYPE.test(type)
            ? type
            : 'unrecognized',
        charge: unresolved(requestId, record),
      };
    },

    async result(requestId, options = {}): Promise<ResultOutcome> {
      checkRequestId(requestId);
      const { client, record } = guarded({
        method: 'GET',
        url: `${requests}/${requestId}`,
        ...signalRule(options.signal),
      });
      let data: unknown;
      try {
        const answer: { data: unknown } = await client.queue.result(model, {
          requestId,
          ...abortOption(options.signal),
        });
        data = answer.data;
      } catch (error) {
        return statusCode(error, record) === 404 && record.failure === undefined
          ? { kind: 'expired' }
          : { kind: 'unavailable', reason: record.failure ?? 'http_status' };
      }
      const parsed = parseImage(data);
      const charge = unresolved(requestId, record);
      return parsed === undefined
        ? { kind: 'invalid', charge }
        : { kind: 'succeeded', ...parsed, charge };
    },

    acquire: (image, expected, options) =>
      acquireLive(base, image, expected, options),
  };
}
