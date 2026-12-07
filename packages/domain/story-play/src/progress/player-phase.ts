import type { Tx } from '@offscreen/document-collections';
import type { PlayerPhase } from '../schemas/progress.js';

export interface PlayerSnapshot {
  readonly phase: PlayerPhase;
  /** Changes whenever the owner view changes; compared on the heartbeat and never sent. */
  readonly revision: string;
}

/**
 * The safe projection of public owner state. The stream authorizes the reader in the same
 * transaction before calling it. Bound when the admission and attempt state contracts land.
 */
export type ReadPlayerPhase = (
  tx: Tx,
  storyId: string,
) => Promise<PlayerSnapshot>;
