import type { Db } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import { ToolCallRunService } from './tool-call-run.service.js';
import { ToolCallRepository } from './tool-call.repository.js';
import type { ToolCallScopes } from './tool-call.types.js';
import { TurnRecordService } from './turn-record.service.js';

/** Writes a turn's record where no call is run: needs no text store and no lock. */
export function createTurnRecords(db: Db): TurnRecordService {
  return new TurnRecordService(new ToolCallRepository(db));
}

export function createToolCallRuns({
  db,
  texts,
  scopes,
}: {
  readonly db: Db;
  /** The store that the results are kept in, as texts of their scope. */
  readonly texts: Pick<
    TextStoreService,
    'prepareText' | 'putText' | 'readText' | 'readTexts' | 'isScopeErased'
  >;
  readonly scopes: ToolCallScopes;
}): ToolCallRunService {
  return new ToolCallRunService(db, new ToolCallRepository(db), texts, scopes);
}
