import type { ConfigurationCapture } from '@offscreen/stories';
import type { PreparedNarrativeStart } from '@offscreen/content-packages';
import type { Tx } from '@offscreen/db';

/**
 * Publishes a prepared experience's material as the story's Library and its authored opening as
 * passage 1, inside the start's transaction (SP-14). The mechanism belongs to SPR-03 T04, which
 * replaces this body; T03 calls it with this signature.
 */
export function publishPrepared(
  _tx: Tx,
  _input: {
    readonly storyId: string;
    readonly experience: PreparedNarrativeStart;
    readonly capture: ConfigurationCapture;
    readonly publishedAt: Date;
  },
): Promise<void> {
  return Promise.reject(new Error('not built: publishPrepared is SPR-03 T04'));
}
