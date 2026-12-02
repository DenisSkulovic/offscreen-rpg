/* TEST-ONLY fixture exact passage reads (D04-E1-14.T01; FIXTURE 2, CUSTODY 4.2 Adoption/Handle/Prepared).
   The caller owns the bounded repeatable-read READ ONLY transaction; this module issues only SELECTs on the exact
   fx_root / fx_revision / fx_adoption rows named by the ref (exact IDs; never latest, title, path or fallback). It never
   selects fx_mount / fx_permission / fx_grant: a historical tuple does not depend on current mount or grant state, so
   unrelated grant withdrawal cannot erase it and no revoked mount is disclosed. Digests are recomputed through the
   fixture codec and compared with the stored bytes; any mismatch yields a typed `unavailable` (no raw SQL/row text).
   SQL is source-reviewed only (no database in this proof). */
import { and, eq } from 'drizzle-orm';
import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { CampaignAuthorityFailure } from '../../dist/server/errors.js';
import { parseAdoption } from '../../dist/server/tuples.js';
import type { D, F } from '../../dist/server/tuples.js';
import { buildRoot, decodeExact, parseRevision, parseRootMembers } from './codec.js';
import type { RootMember } from './codec.js';
import type { FixtureTx } from './seed.js';
import { fxAdoption, fxRevision, fxRoot } from './schema.js';

const KIB = 1024;
const PASSAGE_TAG = 'fixture-passage.v1';
const TITLE_MAX = 160;
const PARAGRAPHS_MAX = 64;
const TEXT_MAX = 64 * KIB;

export type PassageRef = {
  libraryId: UUID;
  storageScopeId: UUID;
  rootId: UUID;
  /** Selected root digest (R[2]). */
  rootDigest: Sha256;
  member: { documentId: UUID; slotId: UUID; versionId: UUID; role: 'passage'; path: string };
  /** Expected exact revision D. */
  d: D;
  /** Exact retained title. */
  title: string;
  /** Expected Adoption F = [adoptionId, adoptionSha]; when present the full adoption provenance is verified. */
  adoption?: F;
  factRef?: readonly [documentId: UUID, slotId: UUID, versionId: UUID, path: string] | null;
  planF?: F;
};

export type Passage = {
  readonly title: string;
  readonly paragraphs: readonly string[];
  readonly prompt: string;
  readonly choices: readonly (readonly [string, string, string, string | null])[];
  readonly refs: { readonly rootId: UUID; readonly d: D; readonly slotId: UUID; readonly versionId: UUID; readonly path: string };
};
export type PassageResult = { readonly status: 'ok'; readonly passage: Passage } | { readonly status: 'unavailable' };
const UNAVAILABLE: PassageResult = Object.freeze({ status: 'unavailable' as const });

/** Already-read exact rows (plain values; detached from the driver). */
export type PassageRecord = {
  root: { libraryId: UUID; ordinal: number; rootId: UUID; rootDigest: string; parentRootId: UUID | null; parentRootDigest: string | null; membersCanonical: string; membersSha: string };
  revision: {
    libraryId: UUID; documentId: UUID; revisionId: string; generation: number; versionId: UUID; storageScopeId: UUID; slotId: UUID;
    role: string; path: string; tupleCanonical: string; tupleSha: string;
  };
  adoption: { adoptionId: UUID; libraryId: UUID; newRootId: UUID; documentId: UUID; revisionId: string; generation: number; adoptionCanonical: string; adoptionSha: string } | null;
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
class Unavailable extends Error {}
const must = (c: boolean): void => {
  if (!c) throw new Unavailable();
};
const deepFreeze = <T>(v: T): T => {
  if (typeof v === 'object' && v !== null) {
    for (const x of Object.values(v)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
};
const str = (v: unknown, max: number, min = 0): string => {
  must(typeof v === 'string' && v.length >= min && v.length <= max && v === v.normalize('NFC'));
  return v as string;
};

function parseContent(payload: string): Omit<Passage, 'refs'> {
  must(payload.length <= TEXT_MAX);
  let v: unknown;
  try { v = JSON.parse(payload); } catch { return fail(); }
  must(Array.isArray(v) && v.length === 2 && v[0] === PASSAGE_TAG && Array.isArray(v[1]) && v[1].length === 4);
  const [title, paragraphs, prompt, choices] = (v as unknown[][])[1] as unknown[];
  must(Array.isArray(paragraphs) && paragraphs.length <= PARAGRAPHS_MAX && Array.isArray(choices) && choices.length <= 8);
  return {
    title: str(title, TITLE_MAX, 1),
    paragraphs: (paragraphs as unknown[]).map((p) => str(p, TEXT_MAX)),
    prompt: str(prompt, TEXT_MAX),
    choices: (choices as unknown[]).map((c) => {
      must(Array.isArray(c) && c.length === 4 && (c[3] === null || typeof c[3] === 'string'));
      const t = c as unknown[];
      return [str(t[0], 128, 1), str(t[1], 256, 1), str(t[2], 1024), t[3] === null ? null : str(t[3], 1024)] as const;
    }),
  };
}
const fail = (): never => {
  throw new Unavailable();
};

/** Pure: verifies rows against the expected ref; returns a detached deep-frozen passage or `unavailable`. Never throws. */
export function validatePassage(rec: PassageRecord, ref: PassageRef): PassageResult {
  try {
    const { root, revision: rv, adoption: ad } = rec;
    const [scopeId, documentId, revisionId, generation] = ref.d;
    must(root.libraryId === ref.libraryId && root.rootId === ref.rootId && root.rootDigest === ref.rootDigest);
    must(scopeId === ref.storageScopeId && documentId === ref.member.documentId && generation === 1);
    // Root: decode members, recompute the root digest tuple (ordinal, parent ref, members) and compare stored bytes.
    const members = decodeExact({ canonical: root.membersCanonical, sha256: root.membersSha as Sha256 }, parseRootMembers, 32 * KIB).value;
    const parent: F | null = root.parentRootId === null ? null : [root.parentRootId, root.parentRootDigest as Sha256];
    must(root.parentRootId === null || typeof root.parentRootDigest === 'string');
    const rebuilt = buildRoot(root.libraryId, root.rootId, members as RootMember[], { ordinal: root.ordinal, parent });
    must(rebuilt.canonical === root.membersCanonical && rebuilt.sha256 === root.membersSha && rebuilt.r[2] === ref.rootDigest);
    const hits = members.filter((m) => m[0] === ref.member.path && m[1] === 'passage' && m[2] === ref.member.slotId && m[3] === ref.member.versionId && same(m[4], ref.d));
    must(hits.length === 1);
    // Revision: exact row identity, digest of canonical bytes, tuple fields bound to the member.
    must(rv.libraryId === ref.libraryId && rv.documentId === documentId && rv.revisionId === revisionId && rv.generation === 1);
    must(rv.storageScopeId === scopeId && rv.slotId === ref.member.slotId && rv.versionId === ref.member.versionId && rv.role === 'passage' && rv.path === ref.member.path);
    const rev = decodeExact({ canonical: rv.tupleCanonical, sha256: rv.tupleSha as Sha256 }, parseRevision, 128 * KIB);
    const t = rev.value;
    must(rev.sha256 === revisionId && rv.tupleSha === revisionId);
    must(t[1] === scopeId && t[2] === ref.libraryId && t[3] === documentId && t[5] === ref.member.slotId && t[6] === ref.member.versionId && t[7] === 'passage' && t[8] === ref.member.path);
    const content = parseContent(t[9]);
    must(content.title === ref.title);
    // Adoption provenance (when the ref names it): exact row, bytes, handle, D, plan and fact bindings.
    if (ref.adoption !== undefined) {
      must(ad !== null && ad.adoptionId === ref.adoption[0] && ad.adoptionSha === ref.adoption[1]);
      const a = ad as NonNullable<typeof ad>;
      must(a.libraryId === ref.libraryId && a.newRootId === ref.rootId && a.documentId === documentId && a.revisionId === revisionId && a.generation === 1);
      const dec = decodeExact({ canonical: a.adoptionCanonical, sha256: a.adoptionSha as Sha256 }, parseAdoption, 8 * KIB).value;
      const handle = dec[7];
      must(same(dec[6], ref.d) && dec[5][0][1] === ref.rootId && dec[5][0][2] === ref.rootDigest && dec[5][0][0] === ref.libraryId);
      must(handle[1] === ref.libraryId && handle[2] === ref.rootId && handle[3] === ref.member.slotId && handle[4] === ref.member.versionId && same(handle[5], ref.d));
      must(dec[4] === documentId);
      if (ref.planF !== undefined) must(same(dec[8], ref.planF));
      if (ref.factRef !== undefined) must(same(dec[9], ref.factRef));
    }
    return deepFreeze({
      status: 'ok' as const,
      passage: { ...content, refs: { rootId: ref.rootId, d: [...ref.d] as unknown as D, slotId: ref.member.slotId, versionId: ref.member.versionId, path: ref.member.path } },
    });
  } catch (e) {
    if (e instanceof Unavailable || e instanceof CampaignAuthorityFailure) return UNAVAILABLE;
    return UNAVAILABLE; // any other decode fault is also typed unavailable; never raw row/driver text
  }
}

/** SELECT-only exact read inside the caller's RR read-only tx. No latest, no fallback, no mount/grant/permission read. */
export async function readSelectedPassage(tx: FixtureTx, ref: PassageRef): Promise<PassageResult> {
  try {
    const roots = await tx.select().from(fxRoot).where(and(eq(fxRoot.libraryId, ref.libraryId), eq(fxRoot.rootId, ref.rootId)));
    const root = roots[0];
    if (roots.length !== 1 || root === undefined) return UNAVAILABLE;
    let parentRootDigest: string | null = null;
    if (root.parentRootId !== null && root.parentOrdinal !== null) {
      const ps = await tx.select().from(fxRoot).where(and(eq(fxRoot.libraryId, ref.libraryId), eq(fxRoot.ordinal, root.parentOrdinal), eq(fxRoot.rootId, root.parentRootId)));
      if (ps.length !== 1 || ps[0] === undefined) return UNAVAILABLE;
      parentRootDigest = ps[0].rootDigest;
    }
    const revs = await tx.select().from(fxRevision).where(and(
      eq(fxRevision.libraryId, ref.libraryId), eq(fxRevision.documentId, ref.d[1]), eq(fxRevision.revisionId, ref.d[2]), eq(fxRevision.generation, ref.d[3]),
    ));
    const rv = revs[0];
    if (revs.length !== 1 || rv === undefined) return UNAVAILABLE;
    let adoption: PassageRecord['adoption'] = null;
    if (ref.adoption !== undefined) {
      const ads = await tx.select().from(fxAdoption).where(and(eq(fxAdoption.adoptionId, ref.adoption[0]), eq(fxAdoption.libraryId, ref.libraryId)));
      const a = ads[0];
      if (ads.length !== 1 || a === undefined) return UNAVAILABLE;
      adoption = {
        adoptionId: a.adoptionId, libraryId: a.libraryId, newRootId: a.newRootId, documentId: a.documentId, revisionId: a.revisionId, generation: a.generation,
        adoptionCanonical: a.adoptionCanonical, adoptionSha: a.adoptionSha,
      };
    }
    return validatePassage({
      root: {
        libraryId: root.libraryId, ordinal: root.ordinal, rootId: root.rootId, rootDigest: root.rootDigest, parentRootId: root.parentRootId, parentRootDigest,
        membersCanonical: root.membersCanonical, membersSha: root.membersSha,
      },
      revision: {
        libraryId: rv.libraryId, documentId: rv.documentId, revisionId: rv.revisionId, generation: rv.generation, versionId: rv.versionId, storageScopeId: rv.storageScopeId,
        slotId: rv.slotId, role: rv.role, path: rv.path, tupleCanonical: rv.tupleCanonical, tupleSha: rv.tupleSha,
      },
      adoption,
    }, ref);
  } catch {
    return UNAVAILABLE; // typed; no raw SQL/driver text
  }
}
