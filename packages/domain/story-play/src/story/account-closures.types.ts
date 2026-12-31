import type { Tx } from '@offscreen/db';

/** Whether an account is closed (SP-465), as the sign-in that the host composes answers it. */
export interface AccountClosures {
  isClosed(tx: Tx, userId: string): Promise<boolean>;
}
