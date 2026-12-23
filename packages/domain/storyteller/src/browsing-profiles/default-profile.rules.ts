import { toPresentation } from '../profiles/content.mapper.js';
import { bodySha256 } from '../profiles/profile-identity.rules.js';
import type { CatalogueRepository } from './catalogue.repository.js';
import type { DefaultProfileResult } from './catalogue.types.js';

/** Platform default built-in profile key (E2 §3). */
export const DEFAULT_BUILTIN_KEY = 'novelist' as const;

type BuiltinHead = Awaited<ReturnType<CatalogueRepository['findBuiltinHead']>>;

/** An absent, archived or tampered default is unavailable; never another profile. */
export function decideDefaultProfile(row: BuiltinHead): DefaultProfileResult {
  if (!row || row.isArchived || bodySha256(row.body) !== row.bodySha256) {
    return { status: 'unavailable' };
  }
  return {
    status: 'available',
    pin: { profileId: row.profileId, revisionId: row.headRevisionId },
    kind: row.kind,
    builtinKey: row.builtinKey,
    name: row.name,
    description: row.description,
    presentation: toPresentation(row.presentation),
  };
}
