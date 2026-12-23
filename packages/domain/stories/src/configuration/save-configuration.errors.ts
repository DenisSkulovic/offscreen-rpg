import type { NotAvailable, OperationConflict } from '../story/story.types.js';

/** A refusal decided after the save has written; thrown so its transaction rolls back. */
export class SaveRefused extends Error {
  constructor(readonly outcome: NotAvailable | OperationConflict) {
    super(outcome.kind);
    this.name = 'SaveRefused';
  }
}
