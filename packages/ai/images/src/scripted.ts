import { randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { validateImage } from './image-format.js';
import { checkModelAndPrice, checkRequestId, prepareJob } from './request.js';
import type {
  ChargeEvidence,
  ImageGenerator,
  ResultOutcome,
  ScriptedGeneratorConfig,
  StatusOutcome,
} from './types.js';

const SCRIPTED_URL = 'scripted://image/';
// The submission time and the size travel in the id, so any process answers it the same (PIX-15).
const SCRIPTED_ID = /^scripted-(\d{1,15})-(\d{1,4})x(\d{1,4})-[0-9a-f-]{36}$/u;
const SUBMITS = new Set(['accept', 'lost', 'lost_with_id']);
const RESULTS = new Set([
  'success',
  'failure',
  'invalid',
  'flagged',
  'expired',
]);
const IMAGES = new Set(['valid', 'invalid', 'expired']);
const USD = /^\d{1,12}(?:\.\d{1,12})?$/u;

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.byteLength, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** A grey RGB PNG of the given size: every row is filter byte 0 and mid-grey pixels. */
function greyPng(width: number, height: number): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + width * 3, 0x80);
  row[0] = 0;
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(pixels)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

function checkScript(config: ScriptedGeneratorConfig): void {
  const { script } = config;
  const valid =
    typeof script === 'object' &&
    SUBMITS.has(script.submit) &&
    RESULTS.has(script.result) &&
    IMAGES.has(script.image) &&
    Number.isSafeInteger(script.delayMs) &&
    script.delayMs >= 0 &&
    typeof script.costUsd === 'string' &&
    USD.test(script.costUsd);
  if (!valid) {
    throw new TypeError('image script is invalid');
  }
}

/** The scripted generator: the live lifecycle without a network (PIX-15). */
export function createScriptedGenerator(
  config: ScriptedGeneratorConfig,
): ImageGenerator {
  checkModelAndPrice(config.model, config.unitPriceMicrousd);
  checkScript(config);
  const { script, model, unitPriceMicrousd } = config;
  const now = config.clock ?? Date.now;

  const parse = (requestId: string) => {
    checkRequestId(requestId);
    const match = SCRIPTED_ID.exec(requestId);
    if (match === null) {
      return undefined;
    }
    const [, at, width, height] = match;
    return {
      elapsed: now() - Number(at),
      width: Number(width),
      height: Number(height),
    };
  };
  const exact = (requestId: string, costUsd: string): ChargeEvidence => ({
    state: 'exact',
    costUsd,
    effectId: requestId,
  });

  return {
    supplier: 'scripted',
    model,
    prepare: (request) => prepareJob(request, unitPriceMicrousd),

    submit(job, { permit, signal }) {
      if (signal?.aborted === true) {
        return Promise.resolve({
          kind: 'not_sent',
          reason: 'aborted',
        } as const);
      }
      const allowed: unknown = permit(job.body);
      if (allowed !== true) {
        return Promise.resolve({
          kind: 'not_sent',
          reason: 'permit_refused',
        } as const);
      }
      const requestId = `scripted-${String(now())}-${String(job.width)}x${String(job.height)}-${randomUUID()}`;
      if (script.submit === 'lost') {
        return Promise.resolve({
          kind: 'unknown',
          reason: 'transport',
        } as const);
      }
      if (script.submit === 'lost_with_id') {
        return Promise.resolve({
          kind: 'unknown',
          reason: 'http_status',
          requestId,
        } as const);
      }
      return Promise.resolve({ kind: 'accepted', requestId } as const);
    },

    status(requestId): Promise<StatusOutcome> {
      const job = parse(requestId);
      if (job === undefined) {
        return Promise.resolve({ kind: 'not_found' });
      }
      if (job.elapsed < script.delayMs / 2) {
        return Promise.resolve({ kind: 'queued' });
      }
      if (job.elapsed < script.delayMs) {
        return Promise.resolve({ kind: 'running' });
      }
      return Promise.resolve(
        script.result === 'failure'
          ? {
              kind: 'failed',
              errorType: 'scripted_failure',
              charge: exact(requestId, '0'),
            }
          : { kind: 'completed' },
      );
    },

    result(requestId): Promise<ResultOutcome> {
      const job = parse(requestId);
      if (job === undefined || script.result === 'expired') {
        return Promise.resolve({ kind: 'expired' });
      }
      if (job.elapsed < script.delayMs || script.result === 'failure') {
        return Promise.resolve({ kind: 'unavailable', reason: 'http_status' });
      }
      const charge = exact(requestId, script.costUsd);
      if (script.result === 'invalid') {
        return Promise.resolve({ kind: 'invalid', charge });
      }
      return Promise.resolve({
        kind: 'succeeded',
        image: {
          url: `${SCRIPTED_URL}${requestId}`,
          contentType: 'image/png',
          width: job.width,
          height: job.height,
        },
        flagged: script.result === 'flagged',
        charge,
      });
    },

    acquire(image, expected) {
      const requestId = image.url.startsWith(SCRIPTED_URL)
        ? image.url.slice(SCRIPTED_URL.length)
        : '';
      const job = SCRIPTED_ID.test(requestId) ? parse(requestId) : undefined;
      if (job === undefined) {
        return Promise.resolve({ kind: 'refused' } as const);
      }
      if (script.image === 'expired') {
        return Promise.resolve({ kind: 'expired' } as const);
      }
      const bytes =
        script.image === 'valid'
          ? greyPng(job.width, job.height)
          : new Uint8Array([1, 2, 3]);
      return Promise.resolve(validateImage(bytes, 'image/png', expected));
    },
  };
}
