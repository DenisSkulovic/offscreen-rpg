import type {
  InvocationResult,
  LocalToolBinding,
} from '../tools/invocation.types.js';
import { recoverable } from '../tools/input-check.rules.js';
import type { ToolInvocation, ToolOutcome } from '../ports/ports.types.js';
import type { Db } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import { ErasedScope } from './tool-call.errors.js';
import type { ToolCallRepository } from './tool-call.repository.js';
import {
  decideErasedAnswer,
  decideRecordedAnswer,
  describeResult,
  digestCall,
  isAbandoned,
  isUnanswered,
  parseStoredOutcome,
  summarizeCall,
  type StoredOutcome,
} from './tool-call.rules.js';
import type {
  CallAnswer,
  CallDone,
  CallSummary,
  RecordedCall,
  RunGiven,
  ToolCallScopes,
  TurnRef,
} from './tool-call.types.js';

/** What one call came to, to be recorded. */
interface CallResult {
  readonly state: 'applied' | 'not_invoked' | 'unknown';
  readonly inputDigest: string;
  readonly outcome: ToolOutcome | undefined;
  /** This copy of the call committed the change (AGT-167). */
  readonly committed: boolean;
  /** The kind of the tool that ran; absent where none did. */
  readonly kind?: LocalToolBinding['kind'];
  /** This copy was cancelled or failed before it did anything, and makes no record (AGT-171). */
  readonly abandoned?: boolean;
}

/**
 * Runs one permitted call once and gives every copy of it one answer (AGT-166, AGT-167). A redelivered
 * call answers its recorded result and never runs again, and two copies that both ran are answered
 * from one record; a write whose commit is recorded but whose result was not stored answers a
 * success, while a read without one runs again; a call whose acknowledgement was lost and that left
 * no row is recorded `unknown`, which only a copy that committed changes. Every call that ran to an
 * end, reads included, has a row. Whether a call may run is its caller's decision, made first.
 */
export class ToolCallRunService {
  constructor(
    private readonly db: Pick<Db, 'transaction'>,
    private readonly calls: Pick<ToolCallRepository, keyof ToolCallRepository>,
    private readonly texts: Pick<
      TextStoreService,
      'prepareText' | 'putText' | 'readText' | 'readTexts' | 'isScopeErased'
    >,
    private readonly scopes: ToolCallScopes,
  ) {}

  /** The call's record, if one is there, read outside any transaction. */
  async find(
    turn: TurnRef,
    effectKey: string,
  ): Promise<RecordedCall | undefined> {
    return await this.calls.find(turn.turnId, effectKey);
  }

  /** The turn's recorded calls in their order, each without its result (AGT-201). */
  async listCalls(turn: TurnRef): Promise<CallSummary[]> {
    return await this.db.transaction(async (tx) => {
      const rows = await this.calls.listByTurn(tx, turn);
      const read = await this.texts.readTexts(
        tx,
        turn.scopeId,
        rows.flatMap(({ resultTextId }) => resultTextId ?? []),
      );
      const kept = new Map(read.map(({ id, text }) => [id, text]));
      return rows.map((row) =>
        summarizeCall(
          row,
          row.resultTextId === null ? undefined : kept.get(row.resultTextId),
        ),
      );
    });
  }

  /** From the record where it has an answer; else the tool runs and what it came to is recorded. */
  async answer(
    turn: TurnRef,
    call: ToolInvocation,
    { recorded, binding, signal, withdrawn }: RunGiven,
  ): Promise<CallAnswer> {
    if (recorded !== undefined && !isUnanswered(binding?.kind, recorded)) {
      return { outcome: await this.answerRecorded(turn.scopeId, recorded) };
    }
    if (binding === undefined) {
      return this.refuseUnknown(turn, call);
    }
    const result = await binding.invoke(call.input, {
      effectKey: call.effectKey,
      signal,
    });
    return this.settle(turn, call, {
      kind: binding.kind,
      result,
      abandoned: isAbandoned(result.outcome, withdrawn),
    });
  }

  /** Records what a call that needs no run came to, and answers it. */
  async record(
    turn: TurnRef,
    call: ToolInvocation,
    done: CallDone,
  ): Promise<CallAnswer> {
    return await this.settle(turn, call, done);
  }

  private async answerRecorded(
    scopeId: string,
    row: RecordedCall,
  ): Promise<ToolOutcome> {
    if (row.state === 'unknown') {
      return { kind: 'unknown', recoveryRef: row.effectKey };
    }
    const kept = await this.readKept(scopeId, row.resultTextId);
    return decideRecordedAnswer(row.state, kept);
  }

  private async readKept(
    scopeId: string,
    textId: string | null,
  ): Promise<StoredOutcome | undefined> {
    if (textId === null) {
      return undefined;
    }
    const text = await this.db.transaction((tx) =>
      this.texts.readText(tx, scopeId, textId),
    );
    return text === undefined ? undefined : parseStoredOutcome(text);
  }

  private async refuseUnknown(
    turn: TurnRef,
    call: ToolInvocation,
  ): Promise<CallAnswer> {
    const refused: CallResult = {
      state: 'not_invoked',
      inputDigest: digestCall(call.toolName, call.input),
      outcome: undefined,
      committed: false,
    };
    return this.answerAfterSaving(turn, call, {
      result: refused,
      answer: recoverable('unknown-tool').outcome,
    });
  }

  /** A commit whose acknowledgement was lost left its row, which is then answered from. */
  private async settle(
    turn: TurnRef,
    call: ToolInvocation,
    {
      kind,
      result,
      abandoned = false,
    }: CallDone & { readonly abandoned?: boolean },
  ): Promise<CallAnswer> {
    const { outcome, disposition, custody, cause }: InvocationResult = result;
    const described =
      outcome.kind === 'unknown'
        ? { state: 'unknown' as const, outcome: undefined }
        : describeResult(kind, result);
    const answered = await this.answerAfterSaving(turn, call, {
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
   * (AGT-167), or, when the scope is erased, with no result (AGT-173).
   */
  private async answerAfterSaving(
    turn: TurnRef,
    call: ToolInvocation,
    {
      result,
      answer,
    }: { readonly result: CallResult; readonly answer: ToolOutcome },
  ): Promise<CallAnswer> {
    const { erased, standing } = await this.save(turn, call, result);
    const state = standing?.state ?? result.state;
    const abandoned = result.abandoned === true && standing === undefined;
    if (state !== 'not_invoked' && !abandoned) {
      // What a consumer shows of the work comes from the calls that ran (AGT-174).
      await this.scopes.callRecorded(turn.scopeId);
    }
    if (erased && state !== 'unknown') {
      const effect = state === 'applied' ? state : 'not_invoked';
      return { outcome: decideErasedAnswer(effect) };
    }
    return standing === undefined
      ? { outcome: answer, toRunAgain: abandoned }
      : { outcome: await this.answerRecorded(turn.scopeId, standing) };
  }

  /**
   * Stores the call's row and result under the scope's lock. A row that is there is changed by the
   * copy that committed the change, and a read's row without a result by the copy that has one; any
   * other copy gets it back as `standing`. An erased scope keeps the row without its result text
   * (AGT-173).
   */
  private async save(
    { scopeId, turnId }: TurnRef,
    call: ToolInvocation,
    result: CallResult,
  ): Promise<{ readonly erased: boolean; readonly standing?: RecordedCall }> {
    const { state, inputDigest, outcome, committed } = result;
    const prepared =
      outcome === undefined
        ? undefined
        : await this.texts.prepareText(JSON.stringify(outcome));
    return await this.db.transaction(async (tx) => {
      await this.scopes.lock(tx, scopeId);
      const erased = await this.texts.isScopeErased(tx, scopeId);
      const identity = { turnId, effectKey: call.effectKey };
      const row = await this.calls.find(turnId, call.effectKey, tx);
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
          : this.requireStored(
              scopeId,
              await this.texts.putText(tx, scopeId, prepared),
            );
      if (row === undefined) {
        await this.calls.save(tx, {
          ...identity,
          scopeId,
          tool: call.toolName,
          inputDigest,
          state,
          resultTextId,
        });
      } else {
        await this.calls.attachResult(tx, identity, resultTextId);
      }
      return { erased };
    });
  }

  /** The id of the text just saved; the store gives none for an erased scope (AGT-173). */
  private requireStored(scopeId: string, textId: string | undefined): string {
    if (textId === undefined) {
      throw new ErasedScope(scopeId);
    }
    return textId;
  }
}
