import type {
  PreAdmissionRefusal,
  StartInput,
} from '@offscreen/story-play/schemas';
import type { Drafts, StorytellerChoice } from './storyteller-choice';

/**
 * What the tab keeps of a start it sent: the client key and the participant's own selection (STW-19). It is the start's own input, parsed when read (STW-18).
 */
export type StartRecord = StartInput;

/** `unreadable` is not absence: the record is kept and nothing new may be sent. */
export type StoredStart = StartRecord | 'absent' | 'unreadable';

/** What the participant chose, before the tab gives it a client key. */
export type StartRequest = Omit<StartInput, 'clientKey'>;

export interface ChosenReference {
  collectionId: string;
  title: string;
}

interface HeldStarter {
  key: string;
  title: string;
}

/** What the New Story form holds. */
export interface StartDraft {
  premise: string;
  chosen: StorytellerChoice | undefined;
  references: readonly ChosenReference[];
  /** The starter whose prepared setup the start brings (STW-149). */
  starter: HeldStarter | undefined;
  /** Storyteller prompts as edited, taken or not (STW-65). */
  drafts: Drafts;
  scripted: boolean;
  inspect: boolean;
}

export interface RefusedStart {
  refused: PreAdmissionRefusal;
  /** Of the start that was sent. */
  clientKey?: string;
}

/**
 * `not_sent`: the session was over, so nothing was recorded or sent. `unknown`: the start may have
 * been admitted and the server's read by client key has not answered. `not_found`: that read found
 * nothing yet, which does not prove the start will not commit (STW-20). `arrived`: its client key.
 */
export type StartOutcome =
  | 'storage_unavailable'
  | 'not_sent'
  | 'unknown'
  | 'not_found'
  | RefusedStart
  | { arrived: string };

/** The last start this screen sent. */
export interface LastStart {
  mode: StartInput['mode'];
  /** The Storyteller chosen for it, if any. */
  profileId?: string | undefined;
  /** The recorded start, sent again at the participant's request. */
  resent: boolean;
  outcome: StartOutcome | 'sending';
}

/** One edition of a collection, whose documents never change. */
export interface EditionRef {
  collectionId: string;
  edition: number;
}

/** A collection as a list names it: the edition that attaching would attach. */
export type ListedCollection = EditionRef & { title: string };
