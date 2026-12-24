// Holds a story's lock in a connection of its own, so that the work of a case waits for it at a
// known point: the wait is seen with `waitUntilBlocked`, never slept.
import type { Tx } from '@offscreen/db';
import { createStoryServices } from '@offscreen/stories';
import { deferred } from './deferred.js';
import type { Harness } from './harness.js';

const { stories } = createStoryServices();

/** Resolves once the lock is held; `finish` runs `action` under it, then commits. */
export async function holdStory(h: Harness, storyId: string) {
  const next = deferred<(tx: Tx) => Promise<void>>();
  const locked = deferred();
  const done = h.db.transaction(async (tx) => {
    await stories.lockRoot(tx, storyId);
    locked.resolve(undefined);
    const action = await next.promise;
    await action(tx);
  });
  // A lock that cannot be taken fails the case here, not at its end.
  await Promise.race([locked.promise, done]);
  return {
    finish(action: (tx: Tx) => Promise<void> = () => Promise.resolve()) {
      next.resolve(action);
      return done;
    },
  };
}
