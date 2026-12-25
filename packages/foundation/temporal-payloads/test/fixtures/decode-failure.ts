import { PayloadDecodeError } from '../../src/payload.errors.js';

/** What a caller receives when a payload does not decode: nothing but the reason. */
export function decodeFailure(reason: string) {
  return {
    constructor: PayloadDecodeError,
    type: 'PayloadDecodeError',
    nonRetryable: true,
    message: `Payload decode failed: ${reason}`,
  };
}
