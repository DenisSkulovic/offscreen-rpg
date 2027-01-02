import type { ModelCallService } from '@offscreen/model-execution';
import type { ToolCallRunService } from '@offscreen/agents/persistence';
import type { AttemptEnding, EndedRecords } from './attempt.types.js';

export type ModelCallRecord = Awaited<
  ReturnType<ModelCallService['listCalls']>
>[number];

export type ToolCallRecord = Awaited<
  ReturnType<ToolCallRunService['listCalls']>
>[number];

/** Everything a trace is made of: what is stored of the attempt, and how it ended. */
export interface TracedRecords {
  readonly ended: EndedRecords;
  readonly modelCalls: readonly ModelCallRecord[];
  readonly toolCalls: readonly ToolCallRecord[];
  readonly ending: AttemptEnding;
}

/** The models and suppliers that a call can be booked under. */
export interface BookedNames {
  readonly models: readonly string[];
  readonly suppliers: readonly string[];
  readonly hosts: readonly string[];
}
