import type {
  PreAdmissionRefusal,
  StartInput,
} from '@offscreen/story-play/schemas';

/**
 * What the tab keeps of a start it sent: the client key, the maximum sent and the participant's
 * own selection (STW-19). It is the start's own input, parsed when read (STW-18).
 */
export type StartRecord = StartInput;

/** `unreadable` is not absence: the record is kept and nothing new may be sent. */
export type StoredStart = StartRecord | 'absent' | 'unreadable';

/** What the participant chose, before the tab gives it a client key. */
export type StartRequest = Omit<StartInput, 'clientKey'>;

/**
 * `not_sent`: nothing was recorded or sent. `unknown`: the start may have been admitted and the
 * server's read by client key has not answered. `not_found`: that read found nothing yet, which
 * does not prove the start will not commit (STW-25).
 */
export type StartOutcome =
  | 'storage_unavailable'
  | 'not_sent'
  | 'unknown'
  | 'not_found'
  | { refused: PreAdmissionRefusal; maximum?: string }
  | 'sent';
