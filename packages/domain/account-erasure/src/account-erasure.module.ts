import { createAccountClosures, createAccountErasure } from '@offscreen/authn';
import type { Db } from '@offscreen/db';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import type { Logger } from '@offscreen/observability';
import { createStoryServices } from '@offscreen/stories';
import { createStoryErasure } from '@offscreen/story-play/worker';
import { createStorytellerServices } from '@offscreen/storyteller';
import { AccountContentService } from './content/account-content.service.js';
import { ErasureRunService } from './erasure-run.service.js';

/** @public What the factory answers. */
export interface AccountErasureServices {
  readonly erasureRun: ErasureRunService;
}

/**
 * For the host that starts the run: it needs the database and nothing of the sign-in or writing.
 *
 * @public The command that starts the run calls it, which is not built yet.
 */
export function createAccountErasureServices(
  db: Db,
  logger: Pick<Logger, 'warn' | 'error'>,
  clock: () => number = Date.now,
): AccountErasureServices {
  const { pins, erasure: profiles } = createStorytellerServices();
  const collections = createDocumentCollectionServices();
  const content = new AccountContentService(
    db,
    createStoryServices(pins).members,
    createStoryErasure({ db, logger, closures: createAccountClosures(db) }),
    collections.collections,
    collections.ownCollections,
    profiles,
  );
  return {
    erasureRun: new ErasureRunService(
      createAccountErasure(db),
      content,
      logger,
      clock,
    ),
  };
}
