// Scripted answers of the profile tables, for the specs of the services and repositories.
import {
  storedRow,
  storedRows,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileReceipt,
  storytellerProfileRevision,
  type MemberRole,
} from '../../src/db/tables/index.js';
import { bodySha256 } from '../../src/profiles/profile-identity.rules.js';

export const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const profileId = id(1);
export const body = 'Narrate plainly.';

/** The root of `profileId`: custom, private and active unless patched. */
export const root = (patch: object = {}): ExpectedStatement => ({
  statement: 'from "storyteller_profile" where',
  values: [profileId],
  answer: storedRows([
    storedRow(storytellerProfile, {
      id: profileId,
      kind: 'custom',
      is_public: false,
      is_archived: false,
      ...patch,
    }),
  ]),
});
export const noRoot: ExpectedStatement = {
  statement: 'from "storyteller_profile" where',
  values: [profileId],
};
export const roleOf = (
  userId: string,
  role?: MemberRole,
): ExpectedStatement => ({
  statement: 'select "role" from "storyteller_profile_member"',
  values: [profileId, userId],
  answer: storedRows(
    role === undefined ? [] : [storedRow(storytellerProfileMember, { role })],
  ),
});
export const revisionRow = (n: number, patch: object = {}) =>
  storedRow(storytellerProfileRevision, {
    id: id(n),
    profile_id: profileId,
    revision: n,
    name: 'Dry wit',
    description: '',
    body,
    body_sha256: bodySha256(body),
    presentation: {},
    created_by: 'alice',
    created_at: '2026-12-09 10:00:00+00',
    ...patch,
  });
export const head = (n: number, patch: object = {}): ExpectedStatement => ({
  statement: /"storyteller_profile_revision"\."revision" desc/,
  values: [profileId],
  answer: storedRows([revisionRow(n, patch)]),
});
export const exact = (n: number, patch: object = {}): ExpectedStatement => ({
  statement: 'from "storyteller_profile_revision" where',
  values: [profileId, id(n)],
  answer: storedRows([revisionRow(n, patch)]),
});
/** The one read of a pinned revision, with the kind of its profile. */
export const pinned = (
  n: number,
  {
    kind = 'custom',
    ...patch
  }: { kind?: string; [column: string]: unknown } = {},
): ExpectedStatement => ({
  statement:
    /from "storyteller_profile_revision" inner join "storyteller_profile" on/,
  values: [profileId, id(n)],
  times: 1,
  answer: storedRows([{ ...revisionRow(n, patch), kind }]),
});
export const missingPinned = (n: number): ExpectedStatement => ({
  statement:
    /from "storyteller_profile_revision" inner join "storyteller_profile" on/,
  values: [profileId, id(n)],
});
export const missing = (n: number): ExpectedStatement => ({
  statement: 'from "storyteller_profile_revision" where',
  values: [profileId, id(n)],
});
export const skillLinks: ExpectedStatement = {
  statement: 'from "storyteller_profile_revision_skill"',
};
export const receiptRow = (digest: string, revisionId: string | null = id(3)) =>
  storedRows([
    storedRow(storytellerProfileReceipt, {
      request_digest: digest,
      result_profile_id: profileId,
      result_revision_id: revisionId,
    }),
  ]);
