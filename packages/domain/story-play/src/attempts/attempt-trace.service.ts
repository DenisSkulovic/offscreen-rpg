import type { ToolCallRunService } from '@offscreen/agents/persistence';
import type { ModelCallService } from '@offscreen/model-execution';
import type { WriterRoutes } from '../schemas/writer-routes.schema.js';
import type { AttemptRecord } from '../story/attempt-end.types.js';
import { toAttemptTrace } from './attempt-trace.mapper.js';
import { listBookedNames } from './attempt-trace.rules.js';
import type { AttemptEnding, EndedRecords } from './attempt.types.js';

/** The trace of an ended attempt, from the records its calls left (SP-481). */
export class AttemptTraceService {
  constructor(
    private readonly modelCalls: Pick<ModelCallService, 'listCalls'>,
    private readonly toolCalls: Pick<ToolCallRunService, 'listCalls'>,
    private readonly routes: WriterRoutes,
  ) {}

  async trace(
    ended: EndedRecords,
    ending: AttemptEnding,
  ): Promise<AttemptRecord> {
    const { id: turnId, storyId: scopeId, operationId } = ended.attempt;
    const [modelCalls, toolCalls] = await Promise.all([
      this.modelCalls.listCalls(operationId),
      this.toolCalls.listCalls({ scopeId, turnId }),
    ]);
    return toAttemptTrace(
      { ended, modelCalls, toolCalls, ending },
      listBookedNames(this.routes),
    );
  }
}
