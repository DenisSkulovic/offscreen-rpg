import type { DefinitionRefusal } from './definition.types.js';

/** A definition that is refused, with the refusal code. */
export class MalformedDefinitionError extends Error {
  constructor(
    readonly code: DefinitionRefusal,
    detail: string,
  ) {
    super(detail);
  }
}
