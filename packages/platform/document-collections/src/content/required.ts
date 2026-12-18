import { CorruptContentError } from '@offscreen/text-versioning';

/** A stored chain is whole or corrupt: a part the rows must hold but do not is corruption, never `undefined`. */
export function requiredPart<T>(value: T | undefined, what: string): T {
  if (value === undefined) {
    throw new CorruptContentError(what);
  }
  return value;
}
