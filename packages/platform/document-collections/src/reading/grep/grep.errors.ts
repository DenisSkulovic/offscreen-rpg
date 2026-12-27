import { QUERY_CANCELED } from '../../operations/statement-timeout.rules.js';
import type { BoundedMatchStop } from './grep.types.js';

/**
 * The time budget ran out while decoding on demand. It carries the statement-timeout code so
 * the page loop reports it on the existing `statement_timeout` channel: `statement_timeout`
 * bounds SQL only, and chain decoding runs in this process.
 */
export class DecodeDeadlineError extends Error {
  readonly code = QUERY_CANCELED;
  constructor() {
    super('on-demand decode stopped by the grep time budget or an abort');
    this.name = 'DecodeDeadlineError';
  }
}

export class BoundedMatchStopped extends Error {
  constructor(readonly reason: BoundedMatchStop) {
    super(`bounded match stopped: ${reason}`);
    this.name = 'BoundedMatchStopped';
  }
}
