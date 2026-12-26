import type { LocalToolBinding } from '@offscreen/agents/composition';
import type { ToolInvocation, ToolOutcome } from '@offscreen/agents/turn';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { AttemptService } from '../../../attempts/attempt.service.js';
import type { AttemptExecution } from '../../../attempts/attempt.types.js';
import { AttemptCancellation } from '../../../attempts/attempt-cancellation.state.js';
import { readText, storedTextId } from '../../../story/stored-text.rules.js';
import type { StoryAccessService } from '../../../story/story-access.service.js';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';
import type { StoryHostClient } from '../../../story/story-host.client.js';
import type {
  BriefedToolContext,
  FileRead,
  StoryTool,
  ToolScope,
} from '../../../tools/story-tool.types.js';
import type { ToolCallRepository } from './tool-call.repository.js';
import {
  decideErasedAnswer,
  decideRecordedAnswer,
  decideSealedSubmission,
  describeCause,
  describeResult,
  digestCall,
  isAbandoned,
  isUnanswered,
  parseStoredOutcome,
  SUBMIT,
  type StoredOutcome,
} from './tool-call.rules.js';
import { ToolSpanState } from './tool-span.state.js';
import type { ToolStepAnswer } from '../turn.types.js';

type Invoked = Awaited<ReturnType<LocalToolBinding['invoke']>>;
type Recorded = NonNullable<Awaited<ReturnType<ToolCallRepository['find']>>>;

/** The attempt, which is also the Agents turn id the effect keys are built from (SP-57). */
export interface CallScope {
  readonly storyId: string;
  readonly attemptId: string;
}

/** A call a model answer proposed and nothing ran. */
export interface UnrunCall {
  readonly effectKey: string;
  readonly tool: string;
  readonly input: unknown;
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

/** What one call came to, to be recorded. */
interface CallResult {
  readonly state: 'applied' | 'not_invoked' | 'unknown';
  readonly inputDigest: string;
  readonly outcome: ToolOutcome | undefined;
  /** This copy of the call committed the change (SP-249). */
  readonly committed: boolean;
  /** The kind of the tool that ran; absent where none did. */
  readonly kind?: LocalToolBinding['kind'];
  /** This copy was cancelled or failed before it did anything, and makes no record (SP-57). */
  readonly abandoned?: boolean;
}

/** What one copy of a call answers, unless it is to run again. */
interface CopyAnswer {
  readonly outcome: ToolOutcome;
  /** Nothing is recorded of this copy, so its step ends with an error (SP-57). */
  readonly toRunAgain?: boolean;
  /** What the tool of such a copy threw. */
  readonly cause?: unknown;
}

/**
 * The tools of a turn, and the record of every call, run once (SP-54, SP-57, SP-229, SP-248, SP-249).
 * A redelivered call answers its recorded result and never runs again, and two copies that both ran
 * are answered from one record; a write whose commit is recorded but whose
 * result was not stored answers a success, while a read without one runs again; a call whose
 * acknowledgement was lost and that left no row is recorded `unknown`, which only a copy that
 * committed changes. Every call that ran to an end, reads included, has a row.
 */
export class ToolCallService {
  constructor(
    private readonly tools: readonly StoryTool[],
    private readonly records: Pick<
      ToolCallRepository,
      keyof ToolCallRepository
    >,
    private readonly texts: Pick<
      TextStoreService,
      'prepareText' | 'putTexts' | 'readTexts' | 'isScopeErased'
    >,
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'lockStory'
    >,
    private readonly host: Pick<StoryHostClient, 'announceSilently'>,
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
      this.endWithError(call, cancellation, cause);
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

  /** The calls of an answer that is not used are recorded as never run (SP-69). */
  async recordNotInvoked(
    scope: CallScope,
    calls: readonly UnrunCall[],
  ): Promise<void> {
    if (calls.length === 0) {
      return;
    }
    const known = await this.records.listKnownKeys(
      scope.attemptId,
      calls.map((c) => c.effectKey),
    );
    const fresh = calls
      .filter((c) => !known.has(c.effectKey))
      .map(({ effectKey, tool, input }) => ({
        effectKey,
        tool,
        inputDigest: digestCall(tool, input),
      }));
    if (fresh.length > 0) {
      await this.records.saveNotInvoked(scope, fresh);
    }
  }

  private async bindTools(scope: ToolScope): Promise<LocalToolBinding[]> {
    const bindings: LocalToolBinding[] = [];
    for (const tool of this.tools) {
      bindings.push(...(await tool.bind(scope)));
    }
    return bindings;
  }

  /** The error says what kind of thing failed, and holds no content (SP-57, SP-174). */
  private endWithError(
    { toolName }: ToolInvocation,
    cancellation: AttemptCancellation,
    cause: unknown,
  ): never {
    cancellation.throwIfStoppedFromOutside();
    throw new Error(
      `the tool ${toolName} failed before it had any effect: ${describeCause(cause)}`,
    );
  }

  private async invoke(
    { attempt, binding, cancellation }: BoundCall,
    call: ToolInvocation,
  ): Promise<CopyAnswer> {
    const recorded = await this.records.find(attempt.attemptId, call.effectKey);
    if (await this.isSealedSubmission(attempt, call, recorded)) {
      return this.acceptSubmission(attempt, call, recorded);
    }
    await this.attempts.stopIfWithdrawn(attempt, cancellation);
    if (recorded !== undefined && !isUnanswered(binding?.kind, recorded)) {
      return { outcome: await this.answerRecorded(attempt.storyId, recorded) };
    }
    if (binding === undefined) {
      return this.refuseUnknown(attempt, call);
    }
    const result = await binding.invoke(call.input, {
      effectKey: call.effectKey,
      signal: cancellation.signal,
    });
    return this.settle(attempt, call, {
      kind: binding.kind,
      result,
      abandoned: isAbandoned(result.outcome, cancellation.wasStopped),
    });
  }

  /** A submission this execution sealed, and was not refused for this call (SP-248). */
  private async isSealedSubmission(
    attempt: RunningAttempt,
    call: ToolInvocation,
    recorded: Recorded | undefined,
  ): Promise<boolean> {
    return (
      call.toolName === SUBMIT &&
      recorded?.state !== 'not_invoked' &&
      (await this.attempts.hasSealed(attempt))
    );
  }

  /** Answered as accepted; a call the Worker stopped before recording is recorded now. */
  private async acceptSubmission(
    scope: CallScope,
    call: ToolInvocation,
    recorded: Recorded | undefined,
  ): Promise<CopyAnswer> {
    const accepted = decideSealedSubmission(scope.attemptId);
    return recorded === undefined
      ? this.settle(scope, call, { kind: 'write', result: accepted })
      : { outcome: accepted.outcome };
  }

  private async answerRecorded(
    storyId: string,
    row: Recorded,
  ): Promise<ToolOutcome> {
    if (row.state === 'unknown') {
      return { kind: 'unknown', recoveryRef: row.effectKey };
    }
    const kept = await this.readKept(storyId, row.resultTextId);
    return decideRecordedAnswer(row.state, kept);
  }

  private async readKept(
    storyId: string,
    textId: string | null,
  ): Promise<StoredOutcome | undefined> {
    if (textId === null) {
      return undefined;
    }
    const [stored] = await this.access.inTransaction((tx) =>
      this.texts.readTexts(tx, storyId, [textId]),
    );
    const text = readText(stored);
    return text === undefined ? undefined : parseStoredOutcome(text);
  }

  private async refuseUnknown(
    scope: CallScope,
    call: ToolInvocation,
  ): Promise<CopyAnswer> {
    const refused: CallResult = {
      state: 'not_invoked',
      inputDigest: digestCall(call.toolName, call.input),
      outcome: undefined,
      committed: false,
    };
    return this.record(scope, call, {
      result: refused,
      answer: { kind: 'recoverable', code: 'unknown-tool' },
    });
  }

  /** A commit whose acknowledgement was lost left its row, which `record` then answers from. */
  private async settle(
    scope: CallScope,
    call: ToolInvocation,
    {
      kind,
      result,
      abandoned = false,
    }: {
      readonly kind: LocalToolBinding['kind'];
      readonly result: Invoked;
      readonly abandoned?: boolean;
    },
  ): Promise<CopyAnswer> {
    const { outcome, disposition, custody, cause } = result;
    const described =
      outcome.kind === 'unknown'
        ? { state: 'unknown' as const, outcome: undefined }
        : describeResult(kind, result);
    const answered = await this.record(scope, call, {
      result: {
        ...described,
        inputDigest:
          custody?.intentSha256 ?? digestCall(call.toolName, call.input),
        committed: kind === 'write' && disposition.kind === 'known-applied',
        kind,
        abandoned,
      },
      answer: outcome,
    });
    return { ...answered, cause };
  }

  /**
   * Records the call and answers it: with `answer`, or from the record another copy of it left
   * (SP-249), or, when the story is erased, with no result (SP-204).
   */
  private async record(
    scope: CallScope,
    call: ToolInvocation,
    {
      result,
      answer,
    }: { readonly result: CallResult; readonly answer: ToolOutcome },
  ): Promise<CopyAnswer> {
    const { erased, standing } = await this.save(scope, call, result);
    const state = standing?.state ?? result.state;
    const abandoned = result.abandoned === true && standing === undefined;
    if (state !== 'not_invoked' && !abandoned) {
      // The activity readers see comes from the calls that ran (SP-92, SP-180).
      await this.host.announceSilently(scope.storyId);
    }
    if (erased && state !== 'unknown') {
      const effect = state === 'applied' ? state : 'not_invoked';
      return { outcome: decideErasedAnswer(effect) };
    }
    return standing === undefined
      ? { outcome: answer, toRunAgain: abandoned }
      : { outcome: await this.answerRecorded(scope.storyId, standing) };
  }

  /**
   * Stores the call's row and result under the story's lock. A row that is there is changed by the
   * copy that committed the change, and a read's row without a result by the copy that has one; any
   * other copy gets it back as `standing`. An erased story keeps the row without its result text
   * (SP-204).
   */
  private async save(
    { storyId, attemptId }: CallScope,
    call: ToolInvocation,
    result: CallResult,
  ): Promise<{ readonly erased: boolean; readonly standing?: Recorded }> {
    const { state, inputDigest, outcome, committed } = result;
    const prepared =
      outcome === undefined
        ? undefined
        : await this.texts.prepareText(JSON.stringify(outcome));
    return await this.access.inTransaction(async (tx) => {
      await this.access.lockStory(tx, storyId);
      const erased = await this.texts.isScopeErased(tx, storyId);
      const identity = { attemptId, effectKey: call.effectKey };
      const row = await this.records.find(attemptId, call.effectKey, tx);
      if (row === undefined && result.abandoned) {
        return { erased };
      }
      const unanswered = row !== undefined && isUnanswered(result.kind, row);
      if (row !== undefined && !committed && !unanswered) {
        return { erased, standing: row };
      }
      const resultTextId =
        prepared === undefined || erased
          ? null
          : storedTextId(
              storyId,
              await this.texts.putTexts(tx, storyId, [prepared]),
            );
      if (row === undefined) {
        await this.records.save(tx, {
          ...identity,
          storyId,
          tool: call.toolName,
          inputDigest,
          state,
          resultTextId,
        });
      } else {
        await this.records.attachResult(tx, identity, resultTextId);
      }
      return { erased };
    });
  }
}
