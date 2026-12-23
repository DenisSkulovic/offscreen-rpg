import type { CallFailure } from '../image-job/image-generator.types.js';

/** What one physical request gave: a response read within its bound, or why not. */
export type Sent =
  | {
      readonly kind: 'response';
      readonly status: number;
      readonly headers: Headers;
      readonly bytes: Uint8Array;
    }
  | {
      readonly kind: 'failed';
      readonly reason: CallFailure;
    };

export interface SendRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body?: string;
  readonly signal: AbortSignal | undefined;
  /** The most of the response body that is read; past it the call fails as `malformed`. */
  readonly maxBytes: number;
}
