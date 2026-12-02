/* TEST-ONLY fixture codec (D04-E1-07.T02). Thin fixture-tuple functions over the compiled server tuple
   parsers and encodeExact/decodeExact (CONSTRUCTION 5): no copied D01/D02/D06 codec, no second tuple
   implementation. Only fixture-tagged records that tuples.ts does not own (revision, catalogue seed
   record, manifest, root members) get small strict parsers here. Never imported by core. */
import { isOwnerId, isScalarString, isSha256, isUuidV4 } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { decodeExact, encodeExact } from '../../dist/server/codec.js';
import type { Encoded, Exact, Parser } from '../../dist/server/codec.js';
import { fail } from '../../dist/server/errors.js';
import { parseD, parseF, parseG, parseMember, parsePlan, parseR, parseSetup, parseSource } from '../../dist/server/tuples.js';
import type { D, F, G, GEntry, Member, Plan, R, Setup, Source } from '../../dist/server/tuples.js';

export { decodeExact, encodeExact, parseD, parseF, parseG, parseMember, parsePlan, parseR, parseSetup, parseSource };
export type { D, Encoded, Exact, F, G, GEntry, Member, Parser, Plan, R, Setup, Source };

const KIB = 1024;

// ---- fixed fixture seed values (FIXTURE 2) ----
export const SEED = {
  presetId: 'fixture-harbor',
  profile: 'fixture-neutral',
  baseText: 'A resident finds a sealed greenhouse in the harbor district.',
  direction: 'Follow the selected intention and preserve established facts.',
  mapText: 'The greenhouse has a blue-glass latch.',
  alternateCaretaker: 'caretaker',
  sourceRef: 'fixture-harbor',
  profileRef: 'fixture-neutral',
  policyRef: 'fixture-policy.v1',
} as const;
export const MAP_PATH = 'world/fixture-map.md';
export const TAG_REVISION = 'narrative.fixture-revision.v1';
export const TAG_CATALOGUE = 'narrative.fixture-catalogue.v1';
export const TAG_MANIFEST = 'narrative.fixture-manifest.v1';
export const POINTER_TAG = 'fixture-map-pointer.v1';

export type Level = 'reference-only' | 'compatible-additions' | 'broad';
const LEVELS: readonly Level[] = ['reference-only', 'compatible-additions', 'broad'];
export const DOMAINS = ['characters', 'places', 'world-elements', 'groups', 'history'] as const;
export type Matrix = readonly (readonly [domain: string, level: Level])[];

const matrix = (levels: readonly Level[]): Matrix => DOMAINS.map((d, i) => [d, levels[i] as Level] as const);
export const BROAD_MATRIX: Matrix = matrix(['broad', 'broad', 'broad', 'broad', 'broad']);
export const REFERENCE_MATRIX: Matrix = matrix(Array<Level>(5).fill('reference-only'));
/** Seed-declared compatible-local-additions matrix (used when invention is absent). */
export const COMPATIBLE_MATRIX: Matrix = matrix(Array<Level>(5).fill('compatible-additions'));
/** Prepared start ceiling: compatible for characters/places/world elements, reference-only for groups/history. */
export const PREPARED_CEILING: Matrix = matrix(['compatible-additions', 'compatible-additions', 'compatible-additions', 'reference-only', 'reference-only']);

export type Invention = 'original' | 'source-bound' | undefined;
export const requestedMatrix = (invention: Invention): Matrix =>
  invention === 'original' ? BROAD_MATRIX : invention === 'source-bound' ? REFERENCE_MATRIX : COMPATIBLE_MATRIX;
/** Effective permission is the per-domain minimum. */
export function effectiveMatrix(...ms: readonly (Matrix | null)[]): Matrix {
  return DOMAINS.map((d, i) => {
    let rank = 2;
    for (const m of ms) if (m !== null) rank = Math.min(rank, LEVELS.indexOf((m[i] as readonly [string, Level])[1]));
    return [d, LEVELS[rank] as Level] as const;
  });
}

/** Absent profile or exactly 'fixture-neutral'; no fallback for any other selector. */
export function selectProfile(selector: unknown): typeof SEED.profile {
  if (selector === undefined || selector === SEED.profile) return SEED.profile;
  return fail('refused-shape');
}

// ---- small strict readers for fixture-only tags ----
const BAD = Symbol('refused');
const must = (ok: boolean): void => {
  if (!ok) throw BAD;
};
const arr = (v: unknown, n: number): unknown[] => {
  must(Array.isArray(v) && v.length === n);
  return v as unknown[];
};
const uuid = (v: unknown): UUID => (isUuidV4(v) ? v : (must(false) as never));
const sha = (v: unknown): Sha256 => (isSha256(v) ? v : (must(false) as never));
const str = (v: unknown, max: number): string => {
  must(isScalarString(v) && v.length >= 1 && v.length <= max && !v.includes('\0'));
  return v as string;
};
const lit = <S extends string>(v: unknown, s: S): S => (v === s ? s : (must(false) as never));
const sub = <T>(parser: Parser<T>, v: unknown): T => {
  const out = parser(v);
  must(out !== null);
  return out as T;
};
const guard = <T>(read: (v: unknown) => T): Parser<T> => (v) => {
  try {
    return read(v);
  } catch (e) {
    if (e === BAD) return null;
    throw e;
  }
};

export type KeyKind = 'opening' | 'decision';
export type KeyEntry = readonly [clientKey: string, kind: KeyKind];
const readKey = (v: unknown): KeyEntry => {
  const t = arr(v, 2);
  must(t[1] === 'opening' || t[1] === 'decision');
  return [str(t[0], 128), t[1] as KeyKind];
};
const readAllowlist = (v: unknown): readonly KeyEntry[] => {
  must(Array.isArray(v) && v.length <= 12);
  const out = (v as unknown[]).map(readKey);
  must(new Set(out.map((k) => k[0])).size === out.length);
  must(out.filter((k) => k[1] === 'opening').length <= 4);
  return out;
};

// ---- revision tuple (CUSTODY 4): revisionId = SHA256 of the compact canonical tuple, stored canonical = that exact tuple ----
export type RevisionTuple = readonly [
  tag: typeof TAG_REVISION, storageScopeId: UUID, libraryId: UUID, documentId: UUID, generation: 1, slotId: UUID, versionId: UUID,
  role: string, path: string, payload: string,
];
const ROLES = ['settings', 'premise', 'start', 'map', 'passage', 'fact'] as const;
export const parseRevision: Parser<RevisionTuple> = guard((v) => {
  const t = arr(v, 10);
  must(t[4] === 1);
  must(ROLES.includes(t[7] as (typeof ROLES)[number]));
  must(typeof t[9] === 'string' && isScalarString(t[9]) && t[9].length <= 65536);
  return [lit(t[0], TAG_REVISION), uuid(t[1]), uuid(t[2]), uuid(t[3]), 1, uuid(t[5]), uuid(t[6]), t[7] as string, str(t[8], 256), t[9] as string];
});
export type RevisionInput = {
  libraryId: UUID; storageScopeId: UUID; documentId: UUID; versionId: UUID; slotId: UUID; role: string; path: string; payload: string;
};
export function buildRevision(i: RevisionInput): Encoded<RevisionTuple> & { revisionId: Sha256; d: D } {
  const e = encodeExact(
    [TAG_REVISION, i.storageScopeId, i.libraryId, i.documentId, 1, i.slotId, i.versionId, i.role, i.path, i.payload], parseRevision, 192 * KIB,
  );
  const d = sub(parseD, [i.storageScopeId, i.documentId, e.sha256, 1]);
  return { ...e, revisionId: e.sha256, d };
}

// ---- root members (full bounded snapshot): [path,role,slotId,versionId,D] sorted by ASCII path, <=28 ----
export type RootMember = readonly [path: string, role: string, slotId: UUID, versionId: UUID, D];
export const parseRootMembers: Parser<readonly RootMember[]> = guard((v) => {
  must(Array.isArray(v) && v.length >= 1 && v.length <= 28);
  const out = (v as unknown[]).map((m) => {
    const t = arr(m, 5);
    must(ROLES.includes(t[1] as (typeof ROLES)[number]));
    return [str(t[0], 256), t[1] as string, uuid(t[2]), uuid(t[3]), sub(parseD, t[4])] as RootMember;
  });
  for (let i = 1; i < out.length; i += 1) must((out[i - 1] as RootMember)[0] < (out[i] as RootMember)[0]);
  return out;
});
export const TAG_ROOT = 'narrative.fixture-root.v1';
/** Root digest tuple (CUSTODY 4): [tag,libraryId,ordinal,rootId,parentRootRefOrNull,members]; parent ref is F=[rootId,rootDigest]. */
export type RootTuple = readonly [
  tag: typeof TAG_ROOT, libraryId: UUID, ordinal: number, rootId: UUID, parent: F | null, members: readonly RootMember[],
];
export const parseRootTuple: Parser<RootTuple> = guard((v) => {
  const t = arr(v, 6);
  must(typeof t[2] === 'number' && Number.isInteger(t[2]) && t[2] >= 0 && t[2] <= 2048);
  const parent = t[4] === null ? null : sub(parseF, t[4]);
  must((t[2] === 0) === (parent === null));
  return [lit(t[0], TAG_ROOT), uuid(t[1]), t[2] as number, uuid(t[3]), parent, sub(parseRootMembers, t[5])];
});
/**
 * Members are sorted here. `canonical`/`sha256` are the bare members array (the fx_root.members_* columns);
 * `rootTuple` is the digest tuple and R carries SHA256 of it (never the members digest).
 */
export function buildRoot(
  libraryId: UUID, rootId: UUID, members: readonly RootMember[], opts: { ordinal?: number; parent?: F | null } = {},
): Encoded<readonly RootMember[]> & { r: R; rootTuple: Encoded<RootTuple> } {
  const sorted = [...members].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const e = encodeExact(sorted, parseRootMembers, 32 * KIB);
  const rootTuple = encodeExact([TAG_ROOT, libraryId, opts.ordinal ?? 0, rootId, opts.parent ?? null, sorted], parseRootTuple, 40 * KIB);
  return { ...e, r: sub(parseR, [libraryId, rootId, rootTuple.sha256, 'library.root.v1']), rootTuple };
}
export const memberOf = (r: R, m: RootMember): Encoded<Member> =>
  encodeExact([r, m[0], m[1], m[2], m[3], m[4]], parseMember, 4 * KIB);

// ---- selected sources ----
export const buildLocalSource = (member: Member): Encoded<Source> => encodeExact(['local', member], parseSource, 8 * KIB);
/** Pointer payload: compact JSON of ["fixture-map-pointer.v1",catalogueF,sourceMember,grantTuple]. */
export function pointerPayload(catalogueF: F, sourceMember: Member, grant: GEntry): string {
  return JSON.stringify([POINTER_TAG, catalogueF, sourceMember, grant]);
}
export const buildMountedSource = (pointer: Member, catalogueF: F, sourceMember: Member, grant: GEntry): Encoded<Source> =>
  encodeExact(['mounted', pointer, catalogueF, sourceMember, grant], parseSource, 16 * KIB);

// ---- catalogue seed record (immutable, owner scoped; member and root built BEFORE the digest, no recursion) ----
export type CatalogueRecord = readonly [
  tag: typeof TAG_CATALOGUE, ownerId: string, catalogueId: UUID, presetId: string, profile: string, baseText: string,
  direction: string, mapText: string, sourceRef: string, profileRef: string, policyRef: string, revisionSha: Sha256,
  sourceMember: Member, allowed: readonly [attachmentId: UUID, releaseId: UUID, grantId: UUID], allowlist: readonly KeyEntry[],
];
export const parseCatalogueRecord: Parser<CatalogueRecord> = guard((v) => {
  const t = arr(v, 15);
  must(isOwnerId(t[1]));
  const a = arr(t[13], 3);
  const member = sub(parseMember, t[12]);
  must(member[1] === MAP_PATH && member[2] === 'map');
  return [
    lit(t[0], TAG_CATALOGUE), t[1] as string, uuid(t[2]), lit(t[3], SEED.presetId), lit(t[4], SEED.profile), lit(t[5], SEED.baseText),
    lit(t[6], SEED.direction), lit(t[7], SEED.mapText), lit(t[8], SEED.sourceRef), lit(t[9], SEED.profileRef), lit(t[10], SEED.policyRef),
    sha(t[11]), member, [uuid(a[0]), uuid(a[1]), uuid(a[2])], readAllowlist(t[14]),
  ];
});
export type CatalogueIds = {
  catalogueId: UUID; mountedLibraryId: UUID; mountedRootId: UUID; storageScopeId: UUID; documentId: UUID; versionId: UUID;
  slotId: UUID; attachmentId: UUID; releaseId: UUID; grantId: UUID;
};
export type CatalogueBuild = {
  seed: Encoded<CatalogueRecord>;
  catalogueF: F;
  revision: Encoded<RevisionTuple> & { revisionId: Sha256; d: D };
  root: Encoded<readonly RootMember[]> & { r: R };
  sourceMember: Member;
  allowed: readonly [UUID, UUID, UUID];
};
export function buildCatalogue(ownerId: string, ids: CatalogueIds, allowlist: readonly KeyEntry[]): CatalogueBuild {
  const revision = buildRevision({
    libraryId: ids.mountedLibraryId, storageScopeId: ids.storageScopeId, documentId: ids.documentId, versionId: ids.versionId,
    slotId: ids.slotId, role: 'map', path: MAP_PATH, payload: SEED.mapText,
  });
  const root = buildRoot(ids.mountedLibraryId, ids.mountedRootId, [[MAP_PATH, 'map', ids.slotId, ids.versionId, revision.d]]);
  const sourceMember = memberOf(root.r, [MAP_PATH, 'map', ids.slotId, ids.versionId, revision.d]).value;
  const allowed = [ids.attachmentId, ids.releaseId, ids.grantId] as const;
  const seed = encodeExact(
    [TAG_CATALOGUE, ownerId, ids.catalogueId, SEED.presetId, SEED.profile, SEED.baseText, SEED.direction, SEED.mapText, SEED.sourceRef,
      SEED.profileRef, SEED.policyRef, revision.revisionId, sourceMember, allowed, allowlist],
    parseCatalogueRecord, 64 * KIB,
  );
  return { seed, catalogueF: sub(parseF, [ids.catalogueId, seed.sha256]), revision, root, sourceMember, allowed };
}
/** Recover the generated ids from a verified retained record (restart: never regenerate). */
export function catalogueIdsOf(rec: CatalogueRecord): CatalogueIds {
  const m = rec[12];
  return {
    catalogueId: rec[2], mountedLibraryId: m[0][0], mountedRootId: m[0][1], storageScopeId: m[5][0], documentId: m[5][1],
    versionId: m[4], slotId: m[3], attachmentId: rec[13][0], releaseId: rec[13][1], grantId: rec[13][2],
  };
}
/** Verify retained bytes + digest of a catalogue record (mismatch => typed corrupt-retained). */
export const decodeCatalogue = (pair: Exact): Encoded<CatalogueRecord> => decodeExact(pair, parseCatalogueRecord, 64 * KIB);

// ---- manifest ----
export type OwnerEntry = readonly [ownerId: string, catalogueF: F, mount: GEntry | null, allowlist: readonly KeyEntry[]];
export type ManifestTuple = readonly [tag: typeof TAG_MANIFEST, manifestId: UUID, a: OwnerEntry, b: OwnerEntry];
const readOwnerEntry = (v: unknown): OwnerEntry => {
  const t = arr(v, 4);
  must(isOwnerId(t[0]));
  const mount = t[2] === null ? null : (sub(parseG, [t[2]])[0] as GEntry);
  return [t[0] as string, sub(parseF, t[1]), mount, readAllowlist(t[3])];
};
export const parseManifest: Parser<ManifestTuple> = guard((v) => {
  const t = arr(v, 4);
  const a = readOwnerEntry(t[2]);
  const b = readOwnerEntry(t[3]);
  must(a[0] !== b[0]);
  must(a[3].length + b[3].length <= 12 && a[3].concat(b[3]).filter((k) => k[1] === 'opening').length <= 4);
  return [lit(t[0], TAG_MANIFEST), uuid(t[1]), a, b];
});
export const buildManifest = (manifestId: UUID, a: OwnerEntry, b: OwnerEntry): Encoded<ManifestTuple> =>
  encodeExact([TAG_MANIFEST, manifestId, a, b], parseManifest, 16 * KIB);
/** Fixture hash check: retained canonical bytes must match digest and parse exactly. */
export const verifyManifest = (pair: Exact): Encoded<ManifestTuple> => decodeExact(pair, parseManifest, 16 * KIB);

/** Explicit owner/key/kind allowlist: unknown/third owner or key refused; no positive default. */
export function assertAllowed(manifest: Exact, ownerId: unknown, clientKey: unknown, kind: unknown): void {
  const m = verifyManifest(manifest).value;
  const entry = m.slice(2).find((e) => (e as OwnerEntry)[0] === ownerId) as OwnerEntry | undefined;
  if (entry === undefined) return fail('refused-shape');
  if (!entry[3].some((k) => k[0] === clientKey && k[1] === kind)) return fail('refused-shape');
}

// ---- setup tuple builder (opening setup; FIXTURE 2 order) ----
export type EntryIds = { slotId: UUID; versionId: UUID; documentId: UUID };
export type SetupInput = {
  scope: readonly [string, UUID, UUID, UUID];
  reservedSceneId: UUID; permissionEpoch: number; budgetId: UUID; libraryId: UUID; storageScopeId: UUID; intentId: UUID;
  genesisRootId: UUID; attachmentSetId: UUID; storyAttachmentId: UUID; catalogueF: F; profile?: unknown;
  variant: 'prompt' | 'prepared'; selectedPreparedD: D | null; invention: Invention; hasCustomPrompt: boolean;
  mapSource: 'local' | 'mounted'; grants: G;
  entries: { settings: EntryIds; premise?: EntryIds; start?: EntryIds; map: EntryIds };
};
export function buildSetup(i: SetupInput): Encoded<Setup> {
  const profile = selectProfile(i.profile);
  const prepared = i.variant === 'prepared';
  if (prepared !== (i.selectedPreparedD !== null)) return fail('refused-shape');
  if ((i.mapSource === 'mounted') !== (i.grants.length === 1) || i.grants.length > 1) return fail('refused-shape');
  const needPremise = !prepared || i.hasCustomPrompt;
  if (needPremise !== (i.entries.premise !== undefined) || prepared !== (i.entries.start !== undefined)) return fail('refused-shape');
  const row = (role: string, path: string, e: EntryIds, source: string): unknown[] => [role, path, e.slotId, e.versionId, e.documentId, source];
  const entries: unknown[] = [row('settings', 'system/fixture-settings.json', i.entries.settings, 'settings')];
  if (i.entries.premise !== undefined) entries.push(row('premise', 'STORY_PROMPT.md', i.entries.premise, 'request-premise'));
  if (i.entries.start !== undefined) entries.push(row('start', 'START.md', i.entries.start, 'prepared-seed'));
  entries.push(row('map', MAP_PATH, i.entries.map, 'map-seed'));
  const start = prepared ? PREPARED_CEILING : null;
  const requested = requestedMatrix(i.invention);
  return encodeExact(
    [
      'narrative.fixture-setup.v1', i.scope, i.reservedSceneId, i.permissionEpoch, i.budgetId, i.libraryId, i.storageScopeId, i.intentId,
      i.genesisRootId, i.attachmentSetId, i.storyAttachmentId, i.catalogueF, profile, SEED.policyRef, ['fixture-release.v1', SEED.presetId],
      prepared ? 'prepared' : 'prompt', i.selectedPreparedD, requested, BROAD_MATRIX, start, effectiveMatrix(requested, BROAD_MATRIX, start),
      SEED.direction, i.grants, entries,
    ],
    parseSetup, 512 * KIB,
  );
}
export const buildPlan = (plan: unknown): Encoded<Plan> => encodeExact(plan, parsePlan, 8 * KIB);
