import type { Rejection } from './context.types.js';

/** Messages that cannot join the context. */
export class ContextRejectedError extends Error {
  constructor(readonly reason: Rejection) {
    super(reason);
  }
}
