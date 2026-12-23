import { ApplicationFailure } from '@temporalio/common';

/** Non-retryable decode failure. The message never carries payload content or key material. */
export class PayloadDecodeError extends ApplicationFailure {
  constructor(reason: string, cause?: unknown) {
    super(
      `Payload decode failed: ${reason}`,
      'PayloadDecodeError',
      true,
      [],
      cause instanceof Error ? cause : undefined,
    );
  }
}

export class PayloadTooLargeError extends ApplicationFailure {
  constructor() {
    super(
      'Payload exceeds the object storage ceiling',
      'PayloadTooLargeError',
      true,
    );
  }
}
