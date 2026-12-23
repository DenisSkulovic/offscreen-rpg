import type { PreparedBuiltinProfile } from '@offscreen/storyteller';

export type ValidatedProfile = PreparedBuiltinProfile & {
  manifestDigest: string;
};

/** Every profile of a release tree, or why the tree as a whole is refused. */
export type ReleaseTreeResult =
  { ok: true; profiles: ValidatedProfile[] } | { ok: false; error: Error };
