import type { BoundedMatchStop } from './grep.types.js';

/**
 * The time budget ran out while decoding on demand: `statement_timeout` bounds SQL only, and
 * chain decoding runs in this process. The page loop reports it as a statement timeout.
 */
export class DecodeDeadlineError extends Error {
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
