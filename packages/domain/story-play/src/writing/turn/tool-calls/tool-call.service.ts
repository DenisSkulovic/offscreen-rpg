import type { LocalToolBinding } from '@offscreen/agents/composition';
import type { ToolInvocation, ToolOutcome } from '@offscreen/agents/turn';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import { readText, storedTextId } from '../../../story/stored-text.rules.js';
import type { StoryAccessService } from '../../../story/story-access.service.js';
import type { StoryHostClient } from '../../../story/story-host.client.js';
import type { AttemptCancellation } from '../../../attempts/attempt-cancellation.state.js';
import type { AttemptService } from '../../../attempts/attempt.service.js';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';
import type {
  FileRead,
  StoryTool,
  ToolScope,
} from '../../../tools/story-tool.types.js';
import type { ToolCallRepository } from './tool-call.repository.js';
import {
  decideErasedAnswer,
  decideRecordedAnswer,
  describeResult,
  digestCall,
  parseStoredOutcome,
  type StoredOutcome,
} from './tool-call.rules.js';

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

/** What the turn gives a call beside the call itself. */
export interface CallContext {
  readonly cancellation: AttemptCancellation;
  readonly filesRead: readonly FileRead[];
}

/** What a call came to, and the files read once it has run. */
export interface AnsweredCall {
  readonly outcome: ToolOutcome;
  readonly filesRead: readonly FileRead[];
}

/** The tools bound for one turn: how to run a call of them, and which names they are. */
export interface BoundTools {
  readonly bindings: readonly LocalToolBinding[];
  invoke(call: ToolInvocation, context: CallContext): Promise<AnsweredCall>;
  readonly names: ReadonlySet<string>;
}

interface Turn {
  readonly attempt: RunningAttempt;
  readonly scope: CallScope;
  readonly byName: ReadonlyMap<string, LocalToolBinding>;
  readonly signal: AbortSignal;
}

/** What one call came to, to be recorded. */
interface CallResult {
  readonly state: 'applied' | 'not_invoked' | 'unknown';
  readonly inputDigest: string;
  readonly outcome: ToolOutcome | undefined;
}

/**
 * The tools of a turn, and the record of every call, run once (SP-54, SP-57, SP-229). A redelivered
 * call answers its recorded result and never runs again; a write whose commit is recorded but whose
 * result was not stored answers a success; a call whose acknowledgement was lost and that left no row
 * is recorded `unknown`, for good. Every call, reads included, ends with a row.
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
      'stopIfWithdrawn' | 'hasSealed'
    >,
  ) {}

  /** Binds the tools in their order. */
  async bind(given: Omit<ToolScope, 'filesRead'>): Promise<BoundTools> {
    const toolScope = { ...given, filesRead: new Map<string, FileRead>() };
    const bindings: LocalToolBinding[] = [];
    for (const tool of this.tools) {
      bindings.push(...(await tool.bind(toolScope)));
    }
    const { storyId, attemptId } = toolScope.attempt;
    const turn: Turn = {
      attempt: toolScope.attempt,
      scope: { storyId, attemptId },
      byName: new Map(bindings.map((b) => [b.name, b])),
      signal: toolScope.signal,
    };
    return {
      bindings,
      invoke: async (call, { cancellation, filesRead }) => {
        await this.attempts.stopIfWithdrawn(turn.attempt, cancellation);
        return { outcome: await this.invoke(turn, call), filesRead };
      },
      names: new Set(bindings.map((binding) => binding.name)),
    };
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

  private async invoke(
    { scope, byName, signal }: Turn,
    call: ToolInvocation,
  ): Promise<ToolOutcome> {
    const recorded = await this.records.find(scope.attemptId, call.effectKey);
    if (recorded !== undefined) {
      return this.answerRecorded(scope.storyId, recorded);
    }
    const binding = byName.get(call.toolName);
    if (binding === undefined) {
      return this.refuseUnknown(scope, call);
    }
    const result = await binding.invoke(call.input, {
      effectKey: call.effectKey,
      signal,
    });
    return this.settle(scope, call, { kind: binding.kind, result });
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
  ): Promise<ToolOutcome> {
    const erased = await this.record(scope, call, {
      state: 'not_invoked',
      inputDigest: digestCall(call.toolName, call.input),
      outcome: undefined,
    });
    return erased
      ? decideErasedAnswer('not_invoked')
      : { kind: 'recoverable', code: 'unknown-tool' };
  }

  private async settle(
    scope: CallScope,
    call: ToolInvocation,
    {
      kind,
      result,
    }: { readonly kind: LocalToolBinding['kind']; readonly result: Invoked },
  ): Promise<ToolOutcome> {
    const inputDigest =
      result.custody?.intentSha256 ?? digestCall(call.toolName, call.input);
    const { outcome } = result;
    if (outcome.kind === 'unknown') {
      return this.settleUnknown(scope, call, { outcome, inputDigest });
    }
    const described = describeResult(kind, result);
    const erased = await this.record(scope, call, {
      ...described,
      inputDigest,
    });
    return erased ? decideErasedAnswer(described.state) : outcome;
  }

  /** A commit whose acknowledgement was lost left its row: that is a success, not an unknown. */
  private async settleUnknown(
    scope: CallScope,
    call: ToolInvocation,
    lost: { readonly outcome: ToolOutcome; readonly inputDigest: string },
  ): Promise<ToolOutcome> {
    const row = await this.records.find(scope.attemptId, call.effectKey);
    if (row !== undefined) {
      await this.host.announceSilently(scope.storyId);
      return this.answerRecorded(scope.storyId, row);
    }
    await this.record(scope, call, {
      state: 'unknown',
      inputDigest: lost.inputDigest,
      outcome: undefined,
    });
    return lost.outcome;
  }

  /**
   * Stores the call's row and result; a row a write's own transaction made only gains its result.
   * Returns true when the story is erased: the row is kept without its result text (SP-204).
   */
  private async record(
    scope: CallScope,
    call: ToolInvocation,
    result: CallResult,
  ): Promise<boolean> {
    const erased = await this.save(scope, call, result);
    if (result.state !== 'not_invoked') {
      // The activity readers see comes from the calls that ran (SP-92, SP-180).
      await this.host.announceSilently(scope.storyId);
    }
    return erased;
  }

  private async save(
    { storyId, attemptId }: CallScope,
    call: ToolInvocation,
    { state, inputDigest, outcome }: CallResult,
  ): Promise<boolean> {
    const prepared =
      outcome === undefined
        ? undefined
        : await this.texts.prepareText(JSON.stringify(outcome));
    return await this.access.inTransaction(async (tx) => {
      await this.access.lockStory(tx, storyId);
      const erased = await this.texts.isScopeErased(tx, storyId);
      const resultTextId =
        prepared === undefined || erased
          ? null
          : storedTextId(
              storyId,
              await this.texts.putTexts(tx, storyId, [prepared]),
            );
      const identity = { attemptId, effectKey: call.effectKey };
      await this.records.save(tx, {
        ...identity,
        storyId,
        tool: call.toolName,
        inputDigest,
        state,
        resultTextId,
      });
      if (resultTextId !== null) {
        await this.records.attachResult(tx, identity, resultTextId);
      }
      return erased;
    });
  }
}
