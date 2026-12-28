import type { Tx } from '@offscreen/db';
import type { ToolCallRepository } from './tool-call.repository.js';
import { digestCall } from './tool-call.rules.js';
import type { AppliedCall, NeverRunCall, TurnRef } from './tool-call.types.js';

/** Writes what a turn did where no call is run: its opening, a change committed elsewhere, calls that never ran. */
export class TurnRecordService {
  constructor(
    private readonly calls: Pick<ToolCallRepository, keyof ToolCallRepository>,
  ) {}

  /** In the transaction that saves what points at the turn (SP-205). */
  async open(tx: Tx, turn: TurnRef): Promise<void> {
    await this.calls.saveTurn(tx, turn);
  }

  /** In the transaction that commits the call's change; its result is attached later (SP-57). */
  async recordApplied(
    tx: Tx,
    { scopeId, turnId }: TurnRef,
    { effectKey, tool, inputDigest }: AppliedCall,
  ): Promise<void> {
    await this.calls.save(tx, {
      scopeId,
      turnId,
      effectKey,
      tool,
      inputDigest,
      state: 'applied',
      resultTextId: null,
    });
  }

  /** Records calls that never ran, each once, with a digest of its input only (SP-69, SP-250). */
  async recordNeverRun(
    turn: TurnRef,
    calls: readonly NeverRunCall[],
  ): Promise<void> {
    if (calls.length > 0) {
      await this.calls.saveNotInvoked(
        turn,
        calls.map(({ effectKey, tool, input }) => ({
          effectKey,
          tool,
          inputDigest: digestCall(tool, input),
        })),
      );
    }
  }
}
