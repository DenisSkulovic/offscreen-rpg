import { canonicalJson } from '../canonical.rules.js';
import { toProfileContent } from './content.mapper.js';
import type { ProfileContent } from './profile.schema.js';
import type { RevisionRow } from './profile.types.js';

/** Order of selected skills is not meaningful; the digest sorts it. */
export function normalizeContent(content: ProfileContent): ProfileContent {
  return {
    ...content,
    skillVersionIds: [...content.skillVersionIds].sort(),
  };
}

/** Whether two normalized contents are exactly equal. */
export const isSameContent = (a: ProfileContent, b: ProfileContent): boolean =>
  canonicalJson(a) === canonicalJson(b);

/**
 * A captured skill set must exist and mount: stored versions with distinct
 * names, the rule `SkillService.openSkills` of Agents enforces. `names` are the stored names of
 * the selected unique ids.
 */
export function decideSkillSetRefusal(
  skillVersionIds: readonly string[],
  names: readonly string[],
): 'unknown-skill' | 'ambiguous-skill' | undefined {
  if (names.length !== skillVersionIds.length) {
    return 'unknown-skill';
  }
  return new Set(names).size === names.length ? undefined : 'ambiguous-skill';
}

/** Whether normalized `content` equals the head's content exactly. */
export const isHeadContent = (
  head: RevisionRow,
  skillVersionIds: string[],
  content: ProfileContent,
): boolean =>
  isSameContent(
    normalizeContent(toProfileContent(head, skillVersionIds)),
    content,
  );
