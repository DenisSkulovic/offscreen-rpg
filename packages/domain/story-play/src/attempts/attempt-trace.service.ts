import type { ModelCallService } from '@offscreen/model-execution';
import type { WriterRoutes } from '../schemas/writer-routes.schema.js';
import type { AttemptRecord } from '../story/attempt-end.types.js';
import { toAttemptTrace } from './attempt-trace.mapper.js';
import { listBookedNames } from './attempt-trace.rules.js';
import type { AttemptEnding, EndedRecords } from './attempt.types.js';

/** The trace of an ended attempt, from the records its calls left (SP-481). */
export class AttemptTraceService {
  constructor(
    private readonly calls: Pick<ModelCallService, 'listCalls'>,
    private readonly routes: WriterRoutes,
  ) {}

  async trace(
    ended: EndedRecords,
    ending: AttemptEnding,
  ): Promise<AttemptRecord> {
    const modelCalls = await this.calls.listCalls(ended.attempt.operationId);
    return toAttemptTrace(
      { ended, modelCalls, ending },
      listBookedNames(this.routes),
    );
  }
}
