import { dirname } from 'node:path';

import type { StoryPlayEnvironment } from '@offscreen/story-play';
import { createStorytellerServices } from '@offscreen/storyteller';
import { createAdministrationServices } from '@offscreen/usage/administration';

import { CaseFolderClient } from './cases/case-folder.client.js';
import { createCaseCatalog } from './cases/case.module.js';
import { EvaluationRunService } from './run/evaluation-run.service.js';
import { RunRecordClient } from './run/run-record.client.js';
import { TemporalServerClient } from './trial/temporal-server.client.js';
import { TrialPreparationService } from './trial/trial-preparation.service.js';
import { createTrialStory } from './trial/trial-story.module.js';
import { TrialService } from './trial/trial.service.js';
import type { TrialDatabase } from './trial/trial.service.js';

export interface EvaluationEnvironment {
  /** The `content` folder. */
  readonly contentFolder: string;
  /** The absolute path of the Temporal CLI. */
  readonly temporalCli: string;
  /** What Story Play warns of while a case is played. */
  readonly logger: StoryPlayEnvironment['logger'];
  /** A new database for each trial; closing it removes it. */
  readonly openDatabase: () => Promise<TrialDatabase>;
  /** Aborted when the run is to end early (EVL-65). */
  readonly interrupted: AbortSignal;
}

/** Creates the service that plays cases, with what it plays them on. */
export function createEvaluationRun({
  contentFolder,
  temporalCli,
  logger,
  openDatabase,
  interrupted,
}: EvaluationEnvironment): EvaluationRunService {
  const folders = new CaseFolderClient(contentFolder);
  const temporal = new TemporalServerClient(temporalCli);
  const trials = new TrialService(
    openDatabase,
    new TrialPreparationService(
      folders,
      createStorytellerServices().builtins,
      createAdministrationServices(),
    ),
    async (db, played, replies) =>
      await createTrialStory({ db, temporal, logger }, played, replies),
    interrupted,
  );
  return new EvaluationRunService(
    createCaseCatalog(contentFolder),
    trials,
    temporal,
    new RunRecordClient(dirname(contentFolder)),
  );
}
