import { createSkillService } from '@offscreen/agents/skills';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createStorytellerServices } from '@offscreen/storyteller';
import {
  PublicationService,
  type OpenedDatabase,
} from './publication/publication.service.js';
import { ReleaseTreeService } from './release-tree/release-tree.service.js';
import { SourceFileClient } from './release-tree/source-file.client.js';

export interface PublishServices {
  readonly releaseTree: ReleaseTreeService;
  readonly publication: PublicationService;
}

/** The database, or which of its settings are invalid (names only, no values). */
function openOperatorDatabase(): OpenedDatabase {
  let config;
  try {
    config = readDatabaseConfig(process.env, 'storyteller-publish');
  } catch (error) {
    return {
      ok: false,
      refusal: error instanceof Error ? error.message : String(error),
    };
  }
  return { ok: true, database: createDatabase(config, () => undefined) };
}

/** Creates the two services; only a publication method opens the database. */
export function createPublishServices(
  report: (line: string) => void,
): PublishServices {
  const { builtins } = createStorytellerServices();
  const releaseTree = new ReleaseTreeService(
    new SourceFileClient(),
    createSkillService(),
  );
  return {
    releaseTree,
    publication: new PublicationService(
      releaseTree,
      builtins,
      openOperatorDatabase,
      report,
    ),
  };
}
