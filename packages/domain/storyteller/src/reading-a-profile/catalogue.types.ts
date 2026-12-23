import type { MemberRole, ProfileKind } from '../db/tables/index.js';

export interface ProfileListItem {
  id: string;
  kind: ProfileKind;
  /** The caller's own current role; null for a built-in or public entry. */
  role: MemberRole | null;
  isPublic: boolean;
  isArchived: boolean;
  headRevisionId: string;
  headRevision: number;
  name: string;
  description: string;
}

export interface ProfilePage {
  items: ProfileListItem[];
  /** Opaque keyset cursor; undefined on the last page. */
  nextCursor?: string;
}

export interface SelectableProfileListItem {
  profileId: string;
  headRevisionId: string;
  /** The head's revision number: what a start names with the profile (SP-11). */
  headRevision: number;
  kind: ProfileKind;
  builtinKey: string | null;
  name: string;
  description: string;
  /** The head's body, for the participant to read and edit before a start (STL-9). */
  instructions: string;
  presentation: Record<string, string>;
}

export interface SelectableProfilePage {
  items: SelectableProfileListItem[];
  /** Opaque keyset cursor; undefined on the last page. */
  nextCursor?: string;
}

/** A row of the catalogue page. */
export interface ProfileRow extends ProfileListItem {
  createdAt: string;
}

/** A row of the selectable page, its presentation as stored. */
export interface SelectableRow {
  id: string;
  createdAt: string;
  headRevisionId: string;
  headRevision: number;
  kind: ProfileKind;
  builtinKey: string | null;
  name: string;
  description: string;
  instructions: string;
  presentation: unknown;
}

/** The head of a built-in, as stored. */
export interface BuiltinHead {
  profileId: string;
  kind: ProfileKind;
  builtinKey: string | null;
  isArchived: boolean;
  headRevisionId: string;
  name: string;
  description: string;
  body: string;
  bodySha256: string;
  presentation: unknown;
}
