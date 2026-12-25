import type { Refusal } from './story-play.types.js';

/** Thrown inside a command's transaction so the whole of it rolls back. */
export class Refused extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.refused);
    this.name = 'Refused';
  }
}

/** Something the operation needs (the lock, the database, a stored image) was not available; it did nothing. */
export class StoryPlayUnavailable extends Error {
  /** The refusal a host answers with; a code survives a second copy of this module, a class does not. */
  readonly code = 'unavailable';
  constructor(reason: string, options?: ErrorOptions) {
    super(`story play unavailable: ${reason}`, options);
    this.name = 'StoryPlayUnavailable';
  }
}

/** The commit was not acknowledged; the client repeats the command (SP-22). */
export class StoryPlayOutcomeUnknown extends Error {
  readonly code = 'outcome_unknown';
  constructor() {
    super('the command outcome is unknown; repeat the command');
    this.name = 'StoryPlayOutcomeUnknown';
  }
}

/** The story was erased: work that meets it stores nothing and is cancelled (SP-204). */
export class StoryErased extends Error {
  constructor(storyId: string) {
    super(`story ${storyId} is erased`);
    this.name = 'StoryErased';
  }
}
