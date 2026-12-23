import assert from 'node:assert/strict';
import { normalizeMaskedIds } from '../../src/reading/masks/mask.rules.js';

/** The normalized (lower-case) ids of a masked set a test knows is valid. */
export function normalizedMaskedIds(
  ids: ReadonlySet<string>,
): ReadonlySet<string> {
  const normalized = normalizeMaskedIds(ids);
  assert.ok(normalized.ok, 'masked ids are valid');
  return normalized.ids;
}
