import type { Refusal } from './profile.types.js';

/** Thrown inside a transaction to roll it back with a business outcome. */
export class Rollback extends Error {
  constructor(readonly outcome: Refusal) {
    super(outcome.status);
    this.name = 'Rollback';
  }
}
