import type { SubmitOptions, SubmitOutcome } from './image-generator.types.js';

/** The caller's permit for one send: asked with the exact bytes, before any I/O (PIX-6). */
export class SendPermitService {
  /** The `not_sent` outcome that ends the submission, or undefined when the bytes may be sent. */
  refuseSend(
    body: string,
    { permit, signal }: SubmitOptions,
  ): SubmitOutcome | undefined {
    if (signal?.aborted === true) {
      return { kind: 'not_sent', reason: 'aborted' };
    }
    // Only `true` permits: the port's declared type is not trusted at run time (PIX-6).
    const allowed: unknown = permit(body);
    return allowed === true
      ? undefined
      : { kind: 'not_sent', reason: 'permit_refused' };
  }
}
