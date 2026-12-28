import type { Tx } from '@offscreen/db';
import type { ToolCallRepository } from './tool-call.repository.js';
import type { AppliedCall, NeverRunCall, TurnRef } from './tool-call.types.js';

/** Writes what a turn did where no call is run. */
export class TurnRecordService {
  constructor(
    readonly calls: Pick<ToolCallRepository, keyof ToolCallRepository>,
  ) {}

  open(_tx: Tx, _turn: TurnRef): Promise<void> {
    return Promise.reject(new Error('not built'));
  }

  recordApplied(_tx: Tx, _turn: TurnRef, _call: AppliedCall): Promise<void> {
    return Promise.reject(new Error('not built'));
  }

  recordNeverRun(
    _turn: TurnRef,
    _calls: readonly NeverRunCall[],
  ): Promise<void> {
    return Promise.reject(new Error('not built'));
  }
}
