import type { Tx } from '@offscreen/db';
import type { ModelExecutionServices } from '@offscreen/model-execution';
import type { FinanceLock, UsageServices } from '@offscreen/usage/composition';
import type { Illustration } from '../../../schemas/responses.schema.js';
import type { IllustrationRepository } from '../illustration.repository.js';
import type {
  IllustrationImage,
  IllustrationOpening,
  IllustrationToOpen,
} from '../illustration.types.js';

/** A passage's illustration and its funded image job. Not built. */
export class IllustrationRecordsService {
  constructor(
    readonly records: Pick<
      IllustrationRepository,
      keyof IllustrationRepository
    >,
    readonly operations: Pick<UsageServices['operations'], 'openOperation'>,
    readonly jobs: Pick<
      ModelExecutionServices['imageJobs'],
      'quote' | 'open' | 'read' | 'startPending' | 'queueDisposals'
    >,
  ) {}

  open(
    _tx: Tx,
    _financeLock: FinanceLock,
    _request: IllustrationToOpen,
  ): Promise<IllustrationOpening> {
    throw new Error('not built');
  }

  find(
    _tx: Tx,
    _at: {
      readonly storyId: string;
      readonly passage: number;
      readonly mode: IllustrationToOpen['mode'];
    },
  ): Promise<Illustration | undefined> {
    throw new Error('not built');
  }

  findShownJob(
    _tx: Tx,
    _storyId: string,
    _passage: number,
  ): Promise<string | undefined> {
    throw new Error('not built');
  }

  readImage(
    _jobId: string,
  ): Promise<IllustrationImage | 'not_found' | 'unavailable'> {
    throw new Error('not built');
  }

  startPending(
    _pass: { readonly rows: number; readonly signal: AbortSignal },
    _start: (job: {
      readonly illustrationId: string;
      readonly jobId: string;
    }) => Promise<void>,
  ): Promise<void> {
    throw new Error('not built');
  }

  eraseScope(_tx: Tx, _storyId: string): Promise<void> {
    throw new Error('not built');
  }
}
