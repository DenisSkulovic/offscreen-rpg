import type { DatabaseFailure } from '@offscreen/db';

/** What a record of a failed step says of it, and no more (AE-12). */
export interface Failure {
  readonly failure:
    'in_use' | 'still_listed' | 'refused' | 'failed' | DatabaseFailure['kind'];
  readonly sqlstate?: string;
}
