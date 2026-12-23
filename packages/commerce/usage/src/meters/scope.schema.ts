import { z } from 'zod';
import { text } from '../transaction/input-value.schema.js';

/** A scope part or route part: the scope key's separator U+001F never appears in one. */
export const routePart = text().refine(
  (value) => !value.includes('\u001f'),
  'no separator character',
);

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
