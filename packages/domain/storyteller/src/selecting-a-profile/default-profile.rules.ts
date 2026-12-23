import { toPresentation } from '../profiles/content.mapper.js';
import { bodySha256 } from '../profiles/profile-identity.rules.js';
import type {
  BuiltinHead,
  SelectableProfileListItem,
} from '../reading-a-profile/catalogue.types.js';
import type { ProfilePin } from '../schemas/storyteller.schema.js';

export type DefaultProfileResult =
  | { status: 'unavailable' }
  | ({
      status: 'available';
      pin: ProfilePin;
    } & Pick<
      SelectableProfileListItem,
      'kind' | 'builtinKey' | 'name' | 'description' | 'presentation'
    >);

/** Platform default built-in profile key (E2 §3). */
export const DEFAULT_BUILTIN_KEY = 'novelist' as const;

/** An absent, archived or tampered default is unavailable; never another profile. */
export function decideDefaultProfile(
  row: BuiltinHead | undefined,
): DefaultProfileResult {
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
