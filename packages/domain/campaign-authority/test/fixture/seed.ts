/* TEST-ONLY fixture seed (D04-E1-07.T02). seedFixture writes through an injected executor/transaction;
   it never opens a connection, never reads the filesystem and never infers identity from names.
   Two distinct synthetic users A/B, one immutable per-scenario manifest (UUIDv4 generated once, then
   re-read from SQL on restart), permission/catalogue/mount rows and one separate budget per manifest.
   No positive default exists for an unlisted owner. */
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { UUID } from '@offscreen/story-interface/narrative-campaign';
import { fail } from '../../dist/server/errors.js';
import { assertAllowed, buildCatalogue, buildManifest, catalogueIdsOf, decodeCatalogue, selectProfile, verifyManifest } from './codec.js';
import type { CatalogueBuild, CatalogueIds, Exact, F, GEntry, KeyEntry, Member, OwnerEntry } from './codec.js';
import { fxBudget, fxCatalogue, fxMount, fxPermission } from './schema.js';

/** The injected executor: the caller's own drizzle transaction (or test database). */
export type FixtureTx = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;
export type OwnerLabel = 'A' | 'B';

export type SeedParams = {
  /** Supply to re-read an existing manifest after restart; omit to generate once (UUIDv4). */
  manifestId?: UUID;
  /** Absent or exactly 'fixture-neutral'. */
  profile?: unknown;
  /** Which owners get an owned mounted-source row; default A mounted, B no-mount. */
  mounted?: { readonly A: boolean; readonly B: boolean };
  /** Explicit owner/key/kind allowlist; <=12 keys total, <=4 openings total. */
  allowlist: { readonly A: readonly KeyEntry[]; readonly B: readonly KeyEntry[] };
};
export type OwnerSeed = {
  readonly ownerId: string;
  readonly catalogueF: F;
  readonly sourceMember: Member;
  readonly mount: GEntry | null;
  readonly allowlist: readonly KeyEntry[];
};
export type FixtureManifest = Exact & {
  readonly manifestId: UUID;
  /** Budget id is the manifest id: one separate budget per scenario/case. */
  readonly budgetId: UUID;
  readonly owners: { readonly A: OwnerSeed; readonly B: OwnerSeed };
};

const LABELS: readonly OwnerLabel[] = ['A', 'B'];
/** Unique deterministic synthetic ids derived from the manifest id (never from filesystem or scenario name). */
export const ownerIdOf = (label: OwnerLabel, manifestId: UUID): string => `fixture-${label.toLowerCase()}-${manifestId}`;
const GRANT_EPOCH = 1;
const RELEASE_EPOCH = 1;

const freshIds = (): CatalogueIds => ({
  catalogueId: randomUUID(), mountedLibraryId: randomUUID(), mountedRootId: randomUUID(), storageScopeId: randomUUID(),
  documentId: randomUUID(), versionId: randomUUID(), slotId: randomUUID(), attachmentId: randomUUID(), releaseId: randomUUID(),
  grantId: randomUUID(),
});

/** Caps and shape of the allowlist across both owners (checked before any write). */
export function checkAllowlistCaps(allowlist: SeedParams['allowlist']): void {
  const all = [...allowlist.A, ...allowlist.B];
  if (all.length > 12 || all.filter((k) => k[1] === 'opening').length > 4) fail('over-cap');
}

function catalogueRow(ownerId: string, b: CatalogueBuild): typeof fxCatalogue.$inferInsert {
  return {
    ownerId, catalogueId: b.catalogueF[0], seedCanonical: b.seed.canonical, seedSha: b.seed.sha256,
    sourceRef: b.seed.value[8], profileRef: b.seed.value[9], policyRef: b.seed.value[10], catalogueSha: b.seed.sha256,
    mountedRootId: b.root.r[1], mountedRootCanonical: b.root.canonical, mountedRootSha: b.root.sha256,
    revisionCanonical: b.revision.canonical, revisionSha: b.revision.sha256,
    allowedAttachmentId: b.allowed[0], allowedReleaseId: b.allowed[1], allowedGrantId: b.allowed[2],
  };
}
function mountRow(ownerId: string, b: CatalogueBuild): typeof fxMount.$inferInsert {
  return {
    ownerId, grantId: b.allowed[2], attachmentId: b.allowed[0], releaseId: b.allowed[1], catalogueId: b.catalogueF[0],
    catalogueSha: b.catalogueF[1], mountedRootId: b.root.r[1], mountedRootSha: b.root.sha256,
    releaseEpoch: RELEASE_EPOCH, grantEpoch: GRANT_EPOCH, enabled: true,
  };
}
const userRow = (label: OwnerLabel, ownerId: string) => ({
  id: ownerId, name: `Fixture owner ${label}`, email: `${ownerId}@fixture.invalid`,
});
/** The identity `user` table lives in another package copy of drizzle: use parameterized SQL, not its table object. */
async function readUsers(tx: FixtureTx, id: string): Promise<{ id: string; name: string; email: string }[]> {
  const r = (await tx.execute(sql`select id, name, email from "user" where id = ${id}`)) as unknown;
  const rows = Array.isArray(r) ? r : (r as { rows?: unknown }).rows;
  return (Array.isArray(rows) ? rows : []) as { id: string; name: string; email: string }[];
}
async function insertUser(tx: FixtureTx, u: { id: string; name: string; email: string }): Promise<void> {
  await tx.execute(sql`insert into "user" (id, name, email, email_verified) values (${u.id}, ${u.name}, ${u.email}, false)`);
}
const grantOf = (b: CatalogueBuild): GEntry => [b.allowed[0], b.allowed[1], RELEASE_EPOCH, b.allowed[2], GRANT_EPOCH];

function sameRow(actual: object, expected: object): boolean {
  for (const k of Object.keys(expected)) if ((actual as Record<string, unknown>)[k] !== (expected as Record<string, unknown>)[k]) return false;
  return true;
}

function manifestOf(manifestId: UUID, owners: Record<OwnerLabel, OwnerSeed>): FixtureManifest {
  const entry = (o: OwnerSeed): OwnerEntry => [o.ownerId, o.catalogueF, o.mount, o.allowlist];
  const m = buildManifest(manifestId, entry(owners.A), entry(owners.B));
  return { canonical: m.canonical, sha256: m.sha256, manifestId, budgetId: manifestId, owners };
}

/**
 * Seed (fresh) or re-read (existing manifest) one scenario. All SQL goes through `tx`; source-reviewed only
 * (no database in this task). Re-read compares the exact retained bytes and every immutable column and
 * refuses any drift with a typed CampaignAuthorityFailure; it never regenerates ids.
 */
export async function seedFixture(tx: FixtureTx, params: SeedParams): Promise<FixtureManifest> {
  selectProfile(params.profile);
  checkAllowlistCaps(params.allowlist);
  const mounted = params.mounted ?? { A: true, B: false };
  const existing = params.manifestId === undefined ? [] : await tx.select().from(fxBudget).where(eq(fxBudget.manifestId, params.manifestId));
  if (params.manifestId !== undefined && existing.length === 1) return readFixture(tx, params.manifestId, params);
  if (existing.length !== 0) return fail('corrupt-retained');

  const manifestId: UUID = params.manifestId ?? randomUUID();
  const owners = {} as Record<OwnerLabel, OwnerSeed>;
  const builds: Record<OwnerLabel, CatalogueBuild> = {} as Record<OwnerLabel, CatalogueBuild>;
  for (const label of LABELS) {
    const ownerId = ownerIdOf(label, manifestId);
    const b = buildCatalogue(ownerId, freshIds(), params.allowlist[label]);
    builds[label] = b;
    owners[label] = { ownerId, catalogueF: b.catalogueF, sourceMember: b.sourceMember, mount: mounted[label] ? grantOf(b) : null, allowlist: params.allowlist[label] };
  }
  // A manifest id with leftover rows for these owners is drift, never a fresh seed.
  for (const label of LABELS) {
    const ownerId = (owners[label]).ownerId;
    const leftovers = [
      ...(await readUsers(tx, ownerId)),
      ...(await tx.select().from(fxPermission).where(eq(fxPermission.ownerId, ownerId))),
      ...(await tx.select().from(fxCatalogue).where(eq(fxCatalogue.ownerId, ownerId))),
    ];
    if (leftovers.length !== 0) return fail('corrupt-retained');
  }
  for (const label of LABELS) {
    const ownerId = (owners[label]).ownerId;
    const b = builds[label];
    await insertUser(tx, userRow(label, ownerId));
    await tx.insert(fxPermission).values({ ownerId, enabled: true, epoch: 1, readAllowed: true, writeAllowed: true });
    await tx.insert(fxCatalogue).values(catalogueRow(ownerId, b));
    if (mounted[label]) await tx.insert(fxMount).values(mountRow(ownerId, b));
  }
  await tx.insert(fxBudget).values({ manifestId, openings: 0, operations: 0, chargedBytes: 0 });
  return manifestOf(manifestId, owners);
}

/** Re-read an existing manifest from SQL and verify exact bytes; refuse any drift. */
export async function readFixture(tx: FixtureTx, manifestId: UUID, params?: SeedParams): Promise<FixtureManifest> {
  const budget = await tx.select().from(fxBudget).where(eq(fxBudget.manifestId, manifestId));
  if (budget.length !== 1) return fail('corrupt-retained');
  const owners = {} as Record<OwnerLabel, OwnerSeed>;
  for (const label of LABELS) {
    const ownerId = ownerIdOf(label, manifestId);
    const users = await readUsers(tx, ownerId);
    const perms = await tx.select().from(fxPermission).where(eq(fxPermission.ownerId, ownerId));
    const cats = await tx.select().from(fxCatalogue).where(eq(fxCatalogue.ownerId, ownerId));
    const [u, p, c] = [users[0], perms[0], cats[0]];
    if (users.length !== 1 || perms.length !== 1 || cats.length !== 1 || u === undefined || p === undefined || c === undefined) return fail('corrupt-retained');
    if (!sameRow(u, userRow(label, ownerId))) return fail('corrupt-retained');
    // Hash mismatch / corrupt bytes => typed corrupt-retained from decodeExact.
    const rec = decodeCatalogue({ canonical: c.seedCanonical, sha256: c.seedSha as Exact['sha256'] });
    if (rec.value[1] !== ownerId) return fail('corrupt-retained');
    // Setup drift: rebuilding from the recovered ids must reproduce the exact seed bytes and every immutable column.
    const rebuilt = buildCatalogue(ownerId, catalogueIdsOf(rec.value), rec.value[14]);
    if (rebuilt.seed.canonical !== c.seedCanonical || rebuilt.seed.sha256 !== c.seedSha || !sameRow(c, catalogueRow(ownerId, rebuilt))) return fail('corrupt-retained');
    if (params !== undefined && JSON.stringify(rec.value[14]) !== JSON.stringify(params.allowlist[label])) return fail('corrupt-retained');
    const mounts = await tx.select().from(fxMount).where(eq(fxMount.ownerId, ownerId));
    if (mounts.length > 1) return fail('corrupt-retained');
    const m = mounts[0];
    // Epochs/enabled are mutable by owner-locked writers; only the immutable binding is compared.
    const expectedMount = mountRow(ownerId, rebuilt);
    if (m !== undefined) {
      for (const k of ['grantId', 'attachmentId', 'releaseId', 'catalogueId', 'catalogueSha', 'mountedRootId', 'mountedRootSha'] as const)
        if (m[k] !== expectedMount[k]) return fail('corrupt-retained');
    }
    if (params?.mounted !== undefined && (m !== undefined) !== params.mounted[label]) return fail('corrupt-retained');
    owners[label] = {
      ownerId, catalogueF: rebuilt.catalogueF, sourceMember: rebuilt.sourceMember, mount: m === undefined ? null : grantOf(rebuilt), allowlist: rec.value[14],
    };
  }
  return manifestOf(manifestId, owners);
}

/** Closed allowlist gate; refuses unknown/third owner or key before any capacity charge or write. */
export function requireAllowed(manifest: Exact, ownerId: unknown, clientKey: unknown, kind: unknown): void {
  assertAllowed(manifest, ownerId, clientKey, kind);
}
export { verifyManifest };
