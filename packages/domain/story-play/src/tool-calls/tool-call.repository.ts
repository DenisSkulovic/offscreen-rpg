import type { Db, Tx } from '@offscreen/db';
import type { RecordedCall, TurnRef } from './tool-call.types.js';

/** A call that was never run. */
export interface NotInvokedRow {
  readonly effectKey: string;
  readonly tool: string;
  readonly inputDigest: string;
}

/** The record of one call: its identity, how it stands and the text that holds its result. */
export interface CallRecord extends NotInvokedRow, TurnRef {
  readonly state: 'applied' | 'not_invoked' | 'unknown';
  readonly resultTextId: string | null;
}

/** Turns and tool call records, with the id of a result text. */
export class ToolCallRepository {
  constructor(private readonly db: Db) {}

  find(
    _turnId: string,
    _effectKey: string,
    _executor: Db | Tx = this.db,
  ): Promise<RecordedCall | undefined> {
    return Promise.reject(new Error('not built'));
  }

  saveTurn(_tx: Tx, _turn: TurnRef): Promise<void> {
    return Promise.reject(new Error('not built'));
  }

  saveNotInvoked(
    _turn: TurnRef,
    _calls: readonly NotInvokedRow[],
  ): Promise<void> {
    return Promise.reject(new Error('not built'));
  }

  save(_tx: Tx, _record: CallRecord): Promise<void> {
    return Promise.reject(new Error('not built'));
  }

  attachResult(
    _tx: Tx,
    _identity: Pick<CallRecord, 'turnId' | 'effectKey'>,
    _resultTextId: string | null,
  ): Promise<void> {
    return Promise.reject(new Error('not built'));
  }
}
