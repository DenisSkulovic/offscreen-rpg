// Whether the host API answers as ready, over the checkout's own certificate. Error messages never carry
// what the API answered.
import { request as httpsRequest } from 'node:https';
import type { RequestOptions } from 'node:https';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { codeOf } from './errors.ts';

/** The part of Node's HTTPS request that the readiness probe uses. */
interface ProbeRequest {
  on(event: 'error', listener: (error: Error) => void): unknown;
  end(): unknown;
  destroy(): unknown;
}
interface ProbeResponse {
  readonly statusCode?: number | undefined;
  on(event: 'error' | 'close' | 'end', listener: () => void): unknown;
  resume(): unknown;
  destroy(): unknown;
}
export type SendProbe = (
  options: RequestOptions,
  onResponse: (response: ProbeResponse) => void,
) => ProbeRequest;

export interface ProbeOptions {
  readonly certPem: string;
  readonly port: number;
  readonly request?: SendProbe;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<unknown>;
  readonly deadlineMs?: number;
  readonly attemptMs?: number;
  readonly retryMs?: number;
}

/** What one probe found: a status, or the kind of failure. */
type ProbeOutcome =
  | { readonly status: number | undefined }
  | { readonly failure: 'refused' | 'timeout' | 'transport' };

/** Sends one probe and waits at most `ms`; the connection is closed whatever happened. */
function attempt(
  send: SendProbe,
  options: RequestOptions,
  ms: number,
): Promise<ProbeOutcome> {
  return new Promise((resolve) => {
    let probe: ProbeRequest | undefined;
    let answer: ProbeResponse | undefined;
    // Only the first outcome counts: a promise settles once.
    const finish = (outcome: ProbeOutcome) => {
      clearTimeout(timer);
      resolve(outcome);
      answer?.destroy();
      probe?.destroy();
    };
    const timer = setTimeout(() => {
      finish({ failure: 'timeout' });
    }, ms);
    try {
      probe = send(options, (response) => {
        answer = response;
        response.on('error', () => {
          finish({ failure: 'transport' });
        });
        response.on('close', () => {
          finish({ failure: 'transport' });
        });
        response.on('end', () => {
          finish({ status: response.statusCode });
        });
        response.resume();
      });
    } catch {
      finish({ failure: 'transport' });
      return;
    }
    probe.on('error', (error) => {
      finish({
        failure: codeOf(error) === 'ECONNREFUSED' ? 'refused' : 'transport',
      });
    });
    probe.end();
  });
}

/** Whether the probe said ready; false asks for another try, and anything else throws. */
function isReady(outcome: ProbeOutcome): boolean {
  if ('failure' in outcome) {
    if (outcome.failure === 'refused') {
      return false;
    }
    throw new Error('host API readiness failed', { cause: outcome.failure });
  }
  if (outcome.status !== 200 && outcome.status !== 503) {
    throw new Error('host API readiness returned an unexpected status');
  }
  return outcome.status === 200;
}

/**
 * Bounded no-cookie readiness: GET https://127.0.0.1:<port>/healthz/ready trusting only the leaf. Retries
 * only a refused connection or an authenticated 503; success is exactly 200; anything else (or the
 * total deadline) throws a sanitized error.
 */
export async function waitForApi({
  certPem,
  port,
  request = httpsRequest,
  now = () => performance.now(),
  sleep = delay,
  deadlineMs = 60000,
  attemptMs = 1000,
  retryMs = 250,
}: ProbeOptions): Promise<void> {
  const start = now();
  const remaining = () => deadlineMs - (now() - start);
  while (remaining() > 0) {
    const outcome = await attempt(
      request,
      {
        method: 'GET',
        host: '127.0.0.1',
        port,
        path: '/healthz/ready',
        ca: certPem,
        rejectUnauthorized: true,
        agent: false,
      },
      Math.min(attemptMs, remaining()),
    );
    if (isReady(outcome)) {
      return;
    }
    if (remaining() <= retryMs) {
      break;
    }
    await sleep(retryMs);
  }
  throw new Error('host API readiness deadline exceeded');
}
