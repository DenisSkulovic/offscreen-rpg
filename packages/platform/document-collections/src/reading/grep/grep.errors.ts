import { FilesystemError } from '@mastra/core/workspace';
import { QUERY_CANCELED } from '../../operations/statement-timeout.rules.js';
import type { BoundedMatchStop } from './grep.types.js';

/**
 * Thrown before any query when `maskedDocumentIds` is over the cap or holds a non-UUID id:
 * search and history return the same reasons as an `invalid-query` refusal, grep has no
 * refusal channel, so it throws. A mask is never dropped or half applied.
 */
export class GrepMaskError extends FilesystemError {
  constructor(
    readonly reason: 'too-many-masked' | 'invalid-masked-id',
    path: string,
  ) {
    super(
      `grep refused: ${reason} in maskedDocumentIds`,
      'GREP_INVALID_MASK',
      path,
    );
    this.name = 'GrepMaskError';
  }
}

/**
 * The time budget ran out while decoding on demand. It carries the statement-timeout code so
 * the page loop reports it on the existing `statement-timeout` channel: `statement_timeout`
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
