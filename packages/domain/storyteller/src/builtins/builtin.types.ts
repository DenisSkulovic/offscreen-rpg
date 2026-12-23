import type { PreparedSkill, SkillRefusal } from '../skills/skill.types.js';
import type { BuiltinManifest } from './builtin-manifest.schema.js';
import type { TransactionFailure } from './transaction-outcome.rules.js';

export interface PreparedBuiltinProfile {
  manifest: BuiltinManifest;
  body: string;
  skills: PreparedSkill[];
}

/** Who publishes, and from which source revision. */
export interface PublicationContext {
  operator: string;
  sourceRef: string | null;
}

export type PublishBuiltinRefusalCode =
  | SkillRefusal
  | 'invalid-manifest'
  | 'invalid-content'
  | 'body-mismatch'
  | 'skill-mismatch'
  | 'integrity'
  | 'conflict'
  | 'stale'
  | 'unknown-skill'
  | 'ambiguous-skill';

/** A failure outside the publication contract: storing a skill version, or the profile transaction. */
export type PublishFailure =
  | { operation: 'skill'; skill: string; sqlstate?: string }
  | ({ operation: 'profile' } & TransactionFailure);

export interface Release {
  profileId: string;
  revisionId: string;
  sourceSequence: number;
  manifestDigest: string;
}

export type PublishBuiltinResult =
  | ({ status: 'published' } & Release)
  | ({ status: 'replayed' } & Release)
  | { status: 'refused'; code: PublishBuiltinRefusalCode; path?: string }
  /** Definitively not published; a skill version stored earlier may remain, inert. */
  | { status: 'not-published'; failure: PublishFailure }
  /** COMMIT may have succeeded: resolve with a release read, never by publishing again under another identity. */
  | { status: 'unknown'; failure: PublishFailure };

export type SetBuiltinAvailabilityResult =
  /** `changed` is false when the root was already in the requested state. */
  | { status: 'ok'; profileId: string; archived: boolean; changed: boolean }
  | { status: 'refused'; code: 'not-found' | 'integrity' }
  /** Definitively unchanged. */
  | { status: 'not-changed'; failure: TransactionFailure }
  /** COMMIT may have succeeded; read the state rather than repeating the change. */
  | { status: 'unknown'; failure: TransactionFailure };

export interface BuiltinReleasePin {
  profileId: string;
  revisionId: string;
}
