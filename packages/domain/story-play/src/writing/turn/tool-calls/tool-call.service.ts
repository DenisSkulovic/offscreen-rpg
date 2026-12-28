import type { LocalToolBinding } from '@offscreen/agents/composition';
import type { ToolInvocation } from '@offscreen/agents/turn';
import type { AttemptService } from '../../../attempts/attempt.service.js';
import type { AttemptExecution } from '../../../attempts/attempt.types.js';
import { AttemptCancellation } from '../../../attempts/attempt-cancellation.state.js';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';
import type {
  BriefedToolContext,
  FileRead,
  StoryTool,
  ToolScope,
} from '../../../tools/story-tool.types.js';
import type { ToolCallRunService } from '../../../tool-calls/tool-call-run.service.js';
import type {
  CallAnswer,
  RecordedCall,
  TurnRef,
} from '../../../tool-calls/tool-call.types.js';
import type { TurnRecordService } from '../../../tool-calls/turn-record.service.js';
import {
  decideSealedSubmission,
  describeCause,
  SUBMIT,
} from './tool-call.rules.js';
import { ToolSpanState } from './tool-span.state.js';
import type { ToolStepAnswer, UnrunCall } from '../turn.types.js';

/** The attempt, which is also the Agents turn id the effect keys are built from (SP-57). */
export interface CallScope {
  readonly storyId: string;
  readonly attemptId: string;
}

/** One tool call of an attempt, as plain data. */
export interface ToolCallInput extends AttemptExecution {
  /** What its tools are bound with. */
  readonly scope: BriefedToolContext;
  readonly call: ToolInvocation;
  readonly filesRead: readonly FileRead[];
}

/** One call as it runs here: its attempt, its tool where the turn has one, and its cancellation. */
interface BoundCall {
  readonly attempt: RunningAttempt;
  readonly binding: LocalToolBinding | undefined;
  readonly cancellation: AttemptCancellation;
}

/**
 * The tools of a turn, and each call of one: its attempt, its permission and its span (SP-54, SP-57,
 * SP-229, SP-248). Running a permitted call once and its record are `ToolCallRunService`'s.
 */
export class ToolCallService {
  constructor(
    private readonly tools: readonly StoryTool[],
    private readonly runs: Pick<
      ToolCallRunService,
      'find' | 'answer' | 'record'
    >,
    private readonly turns: Pick<TurnRecordService, 'recordNeverRun'>,
    private readonly attempts: Pick<
      AttemptService,
      'readOwned' | 'stopIfWithdrawn' | 'hasSealed'
    >,
  ) {}

  /**
   * Reads the attempt, binds the tools and runs or replays the call. The tools are given the files
   * read and answer them as they stand after it (SP-244).
   */
  async answerCall(
    { attemptId, executionRef, scope, call, filesRead }: ToolCallInput,
    signal: AbortSignal,
  ): Promise<ToolStepAnswer> {
    const attempt = await this.attempts.readOwned(
      { attemptId, executionRef },
      scope.mode,
    );
    const cancellation = new AttemptCancellation(signal);
    const held = new Map(filesRead.map((file) => [file.path, file]));
    const bindings = await this.bindTools({
      ...scope,
      attempt,
      signal: cancellation.signal,
      filesRead: held,
    });
    const binding = bindings.find((bound) => bound.name === call.toolName);
    const { outcome, toRunAgain, cause } = await new ToolSpanState(
      attempt,
    ).traceTool(call, binding !== undefined, () =>
      this.invoke({ attempt, binding, cancellation }, call),
    );
    // Thrown once the span is written, so that it says what the copy came to.
    if (toRunAgain === true) {
      this.endWithError(call, cause);
    }
    return {
      outcome,
      filesRead: [...held.values()],
      withdrawn: cancellation.wasStopped,
    };
  }

  /** The tools in their order, as a turn is told of them. */
  async bind(
    scope: Omit<ToolScope, 'filesRead'>,
  ): Promise<readonly LocalToolBinding[]> {
    return await this.bindTools({ ...scope, filesRead: new Map() });
  }

  /** Records calls that never ran (SP-69, SP-250). */
  async recordNotInvoked(
    { storyId, attemptId }: CallScope,
    calls: readonly UnrunCall[],
  ): Promise<void> {
    await this.turns.recordNeverRun(
      { scopeId: storyId, turnId: attemptId },
      calls,
    );
  }

  private async bindTools(scope: ToolScope): Promise<LocalToolBinding[]> {
    const bindings: LocalToolBinding[] = [];
    for (const tool of this.tools) {
      bindings.push(...(await tool.bind(scope)));
    }
    return bindings;
  }

  /** The error says what kind of thing failed, and holds no content (SP-281, SP-174). */
  private endWithError({ toolName }: ToolInvocation, cause: unknown): never {
    throw new Error(
      `the tool ${toolName} failed before it had any effect: ${describeCause(cause)}`,
    );
  }

  /** A sealed submission first, then the permission in its own transaction, then the record. */
  private async invoke(
    { attempt, binding, cancellation }: BoundCall,
    call: ToolInvocation,
  ): Promise<CallAnswer> {
    const turn = { scopeId: attempt.storyId, turnId: attempt.attemptId };
    const recorded = await this.runs.find(turn, call.effectKey);
    if (await this.isSealedSubmission(attempt, call, recorded)) {
      return this.acceptSubmission(turn, call, recorded);
    }
    await this.attempts.stopIfWithdrawn(attempt, cancellation);
    return this.runs.answer(turn, call, {
      recorded,
      binding,
      signal: cancellation.signal,
      withdrawn: cancellation.wasStopped,
    });
  }

  /** A submission this execution sealed, and was not refused for this call (SP-248). */
  private async isSealedSubmission(
    attempt: RunningAttempt,
    call: ToolInvocation,
    recorded: RecordedCall | undefined,
  ): Promise<boolean> {
    return (
      call.toolName === SUBMIT &&
      recorded?.state !== 'not_invoked' &&
      (await this.attempts.hasSealed(attempt))
    );
  }

  /** Answered as accepted; a call the Worker stopped before recording is recorded now. */
  private async acceptSubmission(
    turn: TurnRef,
    call: ToolInvocation,
    recorded: RecordedCall | undefined,
  ): Promise<CallAnswer> {
    // The turn's id is the attempt's.
    const accepted = decideSealedSubmission(turn.turnId);
    return recorded === undefined
      ? this.runs.record(turn, call, { kind: 'write', result: accepted })
      : { outcome: accepted.outcome };
  }
}
