// Runs the parts of an attempt in process as the attempt's Workflow runs its Activities: every
// input and answer goes through JSON and is compared strictly, a step's error arrives wrapped, and
// the recorded answers of an execution are kept, so that another run of it goes on at the step that
// failed. The product's time is not recorded: a replayed step is judged by the clock of now.
import assert from 'node:assert/strict';
import { createTurnService } from '@offscreen/agents/turn';
import {
  createPlannedSpans,
  type PlannedSpan,
} from '@offscreen/observability/planned-span';
import type { StoryPlayWorkerServices } from '../../src/story-play-worker.module.js';
import type { AttemptExecution } from '../../src/attempts/attempt.types.js';
import type {
  AttemptEnd,
  Preparation,
} from '../../src/writing/write-passage.service.js';
import { StorytellerTurnService } from '../../src/writing/turn/storyteller-turn.service.js';
import type {
  ModelStepAnswer,
  ToolStepAnswer,
} from '../../src/writing/turn/turn.types.js';

/** A value as it arrives over JSON, which must be the value that was sent. */
function overJson<Value>(value: Value): Value {
  const arrived: unknown = JSON.parse(JSON.stringify(value));
  assert.deepStrictEqual(arrived, value);
  return arrived;
}

/** What the Workflow gets of a step that failed: not the error itself. */
class StepFailed extends Error {
  constructor(cause: unknown) {
    super('the step failed', { cause });
  }
}

/** What one execution has recorded: the answers of its steps that ended. */
interface History {
  readonly prepared: Map<string, Preparation>;
  readonly modelSteps: Map<string, ModelStepAnswer>;
  readonly toolCalls: Map<string, ToolStepAnswer>;
  readonly ends: Map<string, AttemptEnd>;
}

export function createExecutions() {
  const histories = new Map<string, History>();

  return async function runExecution(
    { writePassage, modelStep, toolCalls }: StoryPlayWorkerServices,
    execution: AttemptExecution,
    signal: AbortSignal,
  ): Promise<AttemptEnd> {
    const key = `${execution.attemptId} ${execution.executionRef}`;
    const history: History = histories.get(key) ?? {
      prepared: new Map(),
      modelSteps: new Map(),
      toolCalls: new Map(),
      ends: new Map(),
    };
    histories.set(key, history);

    const step = async <Input, Answer>(
      recorded: Map<string, Answer>,
      id: string,
      input: Input,
      work: (arrived: Input) => Promise<Answer>,
    ): Promise<Answer> => {
      const held = recorded.get(id);
      if (held !== undefined) {
        return overJson(held);
      }
      try {
        const answer = overJson(await work(overJson(input)));
        recorded.set(id, answer);
        return answer;
      } catch (error) {
        throw new StepFailed(error);
      }
    };
    const under = <T>(span: PlannedSpan, work: () => T) =>
      createPlannedSpans().under(span, work);

    try {
      const prepared = await step(
        history.prepared,
        'prepare',
        execution,
        (arrived) => writePassage.prepare(arrived, signal),
      );
      if (prepared.kind === 'end') {
        return prepared.end;
      }
      const { turn, instructionIds, scope, span } = prepared;
      const turns = new StorytellerTurnService(
        (ports) => createTurnService(ports),
        () => Date.now(),
      );
      const finished = await turns.conduct(turn, {
        generate: (request) =>
          step(
            history.modelSteps,
            request.stepId,
            { ...execution, instructionIds, scope, request },
            (input) => under(span, () => modelStep.generate(input, signal)),
          ),
        invokeTool: (call, filesRead) =>
          step(
            history.toolCalls,
            call.effectKey,
            { ...execution, scope, call, filesRead },
            (input) => under(span, () => toolCalls.answerCall(input, signal)),
          ),
        isCancelled: () => signal.aborted,
      });
      // A cancelled execution is refused any further step.
      signal.throwIfAborted();
      const { mode } = scope;
      return await step(
        history.ends,
        'finish',
        { ...execution, mode, span, finished },
        (input) => writePassage.finish(input),
      );
    } catch (error) {
      throw error instanceof StepFailed ? error.cause : error;
    }
  };
}
