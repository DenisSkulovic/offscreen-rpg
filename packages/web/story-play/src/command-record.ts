import { microusdSchema } from '@offscreen/story-play/schemas';
import { z } from 'zod';

/**
 * A sent command whose outcome is not known yet: its kind, story, what it names (the passage and
 * option, the failed attempt, or the setup step or setup with the revision of the Story Prompt) and
 * the maximum sent. No token of the session.
 */
const commandRecordSchema = z.strictObject({
  storyId: z.string().min(1),
  command: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('choose'),
      passage: z.int().min(1),
      option: z.int().min(0),
      maximum: microusdSchema,
    }),
    z.strictObject({
      kind: z.literal('retry'),
      attemptId: z.string().min(1),
      maximum: microusdSchema,
    }),
    z.strictObject({
      kind: z.literal('setup'),
      /** The setup step that was the latest one. */
      stepId: z.string().min(1),
      revision: z.int().min(1),
      maximum: microusdSchema,
    }),
    z.strictObject({
      kind: z.literal('begin'),
      setup: z.int().min(1),
      revision: z.int().min(1),
      maximum: microusdSchema,
    }),
  ]),
});

export type CommandRecord = z.infer<typeof commandRecordSchema>;

/*
 * `sessionStorage` is the store: a remount, a reload or a second screen of this tab sees the
 * same unresolved command.
 */
const listeners = new Set<() => void>();
const emit = () => {
  listeners.forEach((listener) => {
    listener();
  });
};
export function subscribeCommandRecord(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** `undefined`: storage could not be read, which says nothing about what it holds. */
export function readRawCommandRecord(key: string): string | null | undefined {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return undefined;
  }
}

/** `unreadable` is not absence: the record is kept and nothing new may be sent. */
export type StoredCommand = CommandRecord | 'absent' | 'unreadable';

export function parseCommandRecord(
  raw: string | null | undefined,
): StoredCommand {
  if (raw === null) {
    return 'absent';
  }
  try {
    return commandRecordSchema.parse(JSON.parse(raw ?? ''));
  } catch {
    return 'unreadable';
  }
}

/** Only `idle` leaves the paid controls free: nothing is being sent and nothing is unresolved. */
export type CommandStatus =
  'idle' | 'sending' | 'resending' | 'unconfirmed' | 'checking' | 'unreadable';

export function commandStatus({
  stored,
  isSending,
  isResending = false,
  isChecking,
}: {
  stored: StoredCommand;
  isSending: boolean;
  /** What is being sent is the recorded command, once more. */
  isResending?: boolean;
  isChecking: boolean;
}): CommandStatus {
  // An accepted command has no record any more, but its story is still to be read again.
  if (isSending) {
    return isResending ? 'resending' : 'sending';
  }
  if (stored === 'absent') {
    return 'idle';
  }
  if (stored === 'unreadable') {
    return 'unreadable';
  }
  return isChecking ? 'checking' : 'unconfirmed';
}

/** False when it cannot be kept: the command must then not be sent. */
export function saveCommandRecord(key: string, record: CommandRecord): boolean {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(record));
  } catch {
    return false;
  }
  emit();
  return true;
}

/** If the removal fails the record stays, and controls stay disabled. */
export function clearCommandRecord(key: string) {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    return;
  }
  emit();
}

const PREFIX = 'offscreen.command.';

/** A record belongs to the session incarnation (owner tag) that wrote it. */
export const commandRecordKey = (ownerTag: string, storyId: string) =>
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
