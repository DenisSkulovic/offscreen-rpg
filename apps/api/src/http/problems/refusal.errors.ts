import type { RefusalCode } from './refusal.rules.js';

/** What a controller throws for an expected refusal; the global filter renders it. */
export class RefusalError extends Error {
  constructor(
    readonly code: RefusalCode,
    /** `maximum` (maximum_changed), the only field a refusal adds. */
    readonly extra?: { readonly maximum?: string },
  ) {
    super(code);
    this.name = 'RefusalError';
  }
}
