import type { UsageAnswer } from './spending.types.js';

/* Thrown inside Usage's transaction to roll the change back. */
export class GrantExpired extends Error {}
export class Rejected extends Error {
  constructor(readonly answer: UsageAnswer) {
    super('the change was rejected');
  }
}
