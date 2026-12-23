import { z } from 'zod';
import { MODES } from '../db/tables/index.js';
import { MAX_BIGINT } from '../money/money.rules.js';

/*
 * The values every input is made of, with their bounds (USG-46, USG-47). A call whose input
 * does not parse refuses with `invalid_input` and writes nothing.
 */

/** The longest page of accounts, scopes or due reads (USG-65, USG-71, USG-73). */
export const MAX_PAGE = 100;

export const text = (maxBytes = 256) =>
  z
    .string()
    .refine(
      (value) =>
        value.length > 0 &&
        !value.includes('\0') &&
        Buffer.byteLength(value, 'utf8') <= maxBytes,
      `1 to ${String(maxBytes)} UTF-8 bytes without NUL`,
    );
/** A scope part or route part: the scope key's separator U+001F never appears in one. */
export const routePart = text().refine(
  (value) => !value.includes('\u001f'),
  'no separator character',
);
export const micro = z.bigint().min(0n).max(MAX_BIGINT);
export const uuid = z.uuid();

export const mode = z.enum(MODES);
export type Mode = z.infer<typeof mode>;

/** One to three parts of a route; an item names its source and provider (USG-62). */
export const scopeInput = z
  .strictObject({
    source: routePart.nullable(),
    provider: routePart.nullable(),
    item: routePart.nullable(),
  })
  .refine(
    (scope) =>
      scope.item === null || (scope.source !== null && scope.provider !== null),
    'an item names its source and provider',
  );

/** Which operator changed a limit or a freeze, and why. */
export const operatorRecord = { operatorId: text(), reason: text(1024) };
