import type { Tx } from '@offscreen/db';
import type { Admission, ImageJobConsumer } from '@offscreen/model-execution';
import type { IllustrationRepository } from '../illustration.repository.js';
import type { IllustratedStory } from '../illustration.types.js';

/** Answers the image job for an illustration. Not built. */
export class IllustrationJobService implements ImageJobConsumer {
  constructor(
    readonly records: Pick<
      IllustrationRepository,
      'find' | 'findStoryId' | 'finish'
    >,
    readonly story: IllustratedStory,
  ) {}

  lock(_tx: Tx, _subject: string): Promise<void> {
    throw new Error('not built');
  }

  admit(_tx: Tx, _subject: string): Promise<Admission> {
    throw new Error('not built');
  }

  prompt(_tx: Tx, _subject: string): Promise<string | undefined> {
    throw new Error('not built');
  }

  finish(
    _tx: Tx,
    _subject: string,
    _outcome: Parameters<ImageJobConsumer['finish']>[2],
  ): Promise<void> {
    throw new Error('not built');
  }

  notify(_subject: string): Promise<void> {
    throw new Error('not built');
  }
}
