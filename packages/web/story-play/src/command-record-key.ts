const PREFIX = 'offscreen.command.';

/** A record belongs to the session incarnation (owner tag) that wrote it. */
export const pointerKey = (ownerTag: string, storyId: string) =>
  `${PREFIX}${ownerTag}.${storyId}`;

/**
 * Removes this tab's records written under another session incarnation: storage is per tab,
 * and such a record can never be resolved or acted on here.
 */
export function forgetOtherSessions(ownerTag: string) {
  const own = `${PREFIX}${ownerTag}.`;
  try {
    const storage = window.sessionStorage;
    const keys = Array.from({ length: storage.length }, (...[, index]) =>
      storage.key(index),
    );
    for (const key of keys) {
      if (key?.startsWith(PREFIX) && !key.startsWith(own)) {
        storage.removeItem(key);
      }
    }
  } catch {
    // Unreadable storage keeps its records; the screen already says so.
  }
}
