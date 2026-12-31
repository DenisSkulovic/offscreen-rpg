// The two passes of Story Play that a schedule runs, each in a process of its own (SP-471).
import type { Db } from '@offscreen/db';
import { createIllustrationGenerators } from '@offscreen/illustrations';
import {
  createStoredImageServices,
  DISPOSAL_BUDGET_MS,
} from '@offscreen/image-jobs';
import {
  createModelExecutionServices,
  RECONCILIATION_BUDGET_MS,
  type CostSupplier,
} from '@offscreen/model-execution';
import type { ObjectStorage } from '@offscreen/object-storage';
import type { Logger } from '@offscreen/observability';
import { createUsageServices } from '@offscreen/usage/composition';
import type { StoryPlayEnvironment } from './story-play-config.types.js';

/** How many rows a pass takes at a time: of each supplier, or of the images given up. */
const CHORE_ROWS = 100;

/** Corrects estimated costs from the records of the suppliers given (MEX-55). */
export function createCostChore(
  {
    db,
    suppliers,
    logger,
  }: {
    readonly db: Db;
    readonly suppliers: readonly CostSupplier[];
    readonly logger: Pick<Logger, 'warn' | 'error'>;
  },
  usage = createUsageServices(),
) {
  const { reconciliation } = createModelExecutionServices({
    db,
    usage,
    suppliers,
    logger,
    clock: () => new Date(),
  });
  return (signal: AbortSignal) =>
    reconciliation.reconcileCosts(
      { rows: CHORE_ROWS, budgetMs: RECONCILIATION_BUDGET_MS },
      signal,
    );
}

/** Deletes the images that image jobs have given up (IMJ-59). */
export function createPictureChore(
  {
    db,
    storage,
    deployment,
  }: {
    readonly db: Db;
    readonly storage: ObjectStorage;
    readonly deployment: StoryPlayEnvironment['deployment'];
  },
  generators: Parameters<
    typeof createStoredImageServices
  >[0]['generators'] = createIllustrationGenerators(deployment),
) {
  const { images } = createStoredImageServices({ db, generators, storage });
  return (signal: AbortSignal) =>
    images.drain({ rows: CHORE_ROWS, budgetMs: DISPOSAL_BUDGET_MS }, signal);
}
