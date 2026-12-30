import type { RefusalCode } from './refusal.rules.js';

/** What a controller throws for an expected refusal; the global filter renders it. */
export class RefusalError extends Error {
  constructor(readonly code: RefusalCode) {
    super(code);
    this.name = 'RefusalError';
  }
}
