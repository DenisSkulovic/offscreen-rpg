import type { Refusal } from './story.types.js';

/**
 * Thrown by `createInTransaction` for every refusal after a provisional write, so a
 * caller-owned transaction aborts completely. `StoryCreationService.create` converts it to a value.
 */
export class StoryCreationRefused extends Error {
  constructor(readonly outcome: Refusal) {
    super(outcome.kind);
    this.name = 'StoryCreationRefused';
  }
}
