import { z } from 'zod';
import { text } from '../../input/input-value.rules.js';

/** A scope part or route part: the scope key's separator U+001F never appears in one (USG-271). */
export const routePart = text().refine(
  (value) => !value.includes('\u001f'),
  'no separator character',
);

/** One to three parts of a route; an item names its source and provider (USG-84). */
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
