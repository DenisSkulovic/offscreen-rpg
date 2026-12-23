import { ApplicationFailure } from '@temporalio/common';
import { PayloadDecodeError } from '../../src/payload.errors.js';
import { canary, keyA } from './payloads.js';

/** The sanitized, non-retryable decode failure, with the reason it must give when one is named. */
export const decodeError =
  (reason?: string) =>
  (error: unknown): boolean =>
    error instanceof PayloadDecodeError &&
    error instanceof ApplicationFailure &&
    error.nonRetryable === true &&
    error.type === 'PayloadDecodeError' &&
    (reason === undefined ||
      error.message === `Payload decode failed: ${reason}`) &&
    !error.message.includes(canary) &&
    !error.message.includes(keyA.key.toString('hex').slice(0, 16));
