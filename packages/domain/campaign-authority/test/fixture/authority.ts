/* TEST-ONLY fixture authority ports (D04-E1-08.T01): permission, immutable setup selection, manifest allowlist,
   exact once budget charge and original mount locking. Every SQL function runs against the injected caller
   transaction; nothing here opens a connection, commits, signals a wake or creates a table. SQL is source-reviewed
   only (no database in this task); the pure decision functions (authorizePermission, nextEpoch, decideCharge,
   classifyMounts) carry the load-bearing semantics and have no SQL.
   Lock order (PHYSICAL 4): owner permission -> campaign -> operation -> sorted mounts -> custody -> budget LAST.
   This module owns the permission, mounts and budget tiers; `charge` refuses unless the owner permission lock was
   taken first in the same transaction. */
import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Transaction } from '@offscreen/db';
import { fail } from '../../dist/server/errors.js';
import { lookupOperationByClientKey } from '../../dist/server/rows.js';
import type {
  Actor, Absent, Binding, ChargeResult, LockedMounts, ManifestDecision, MountDisposition, OwnerId, Permission, Refusal,
  SetupSelection,
} from '../../dist/server/ports.js';
import { buildSetup, decodeCatalogue, parseD, selectProfile } from './codec.js';
import type { Exact, G, GEntry, Invention } from './codec.js';
import { readFixture } from './seed.js';
import type { FixtureTx } from './seed.js';
import { fxBudget, fxCatalogue, fxMount, fxPermission } from './schema.js';

const MIB = 1024 * 1024;
const INT31_MAX = 2147483647;
/** FIXTURE 3 / PHYSICAL fx_budget: counters, bytes, and per-record reserves. */
export const BUDGET_CAPS = {
  openings: 4, operations: 12, chargedBytes: 32 * MIB, operationBytes: 2 * MIB, openingExtraBytes: 2 * MIB,
} as const;

const db = (tx: Transaction): FixtureTx => tx as unknown as FixtureTx;

/* ------------------------------------------------------------------------------------------ same-tx lock record */
// Per-transaction record of which fixture locks were actually taken, so the budget lock can be proven last and the
// permission mutation can be proven to run under the same owner lock. Keyed by the exact tx object.
const held = new WeakMap<object, Set<string>>();
const mark = (tx: Transaction, key: string): void => {
  const s = held.get(tx) ?? new Set<string>();
  s.add(key);
  held.set(tx, s);
};
const has = (tx: Transaction, key: string): boolean => held.get(tx)?.has(key) === true;

/* ------------------------------------------------------------------------------------------ pure decisions */

export type PermissionNeed = { readonly need: 'read' | 'write'; readonly capturedEpoch?: number };
export type PermissionGate =
  | { readonly status: 'ok'; readonly permission: Permission }
  | Absent
  | Refusal<'read-denied' | 'write-denied' | 'epoch-mismatch'>;

export const effectiveWrite = (p: Permission): boolean => p.enabled && p.readAllowed && p.writeAllowed;
export const effectiveRead = (p: Permission): boolean => p.enabled && p.readAllowed;

/** Current read/write and captured-epoch (ABA) check. Read-only permission passes need:'read' and refuses 'write'. */
export function authorizePermission(p: Permission | null, n: PermissionNeed): PermissionGate {
  if (p === null) return { status: 'absent' };
  if (!effectiveRead(p)) return { status: 'refused', reason: 'read-denied' };
  if (n.need === 'write' && !effectiveWrite(p)) return { status: 'refused', reason: 'write-denied' };
  if (n.capturedEpoch !== undefined && n.capturedEpoch !== p.epoch) return { status: 'refused', reason: 'epoch-mismatch' };
  return { status: 'ok', permission: p };
}

/** Epoch increments (never resets) exactly when effective write authority changes. null = capacity. */
export function nextEpoch(prev: Permission, next: Pick<Permission, 'enabled' | 'readAllowed' | 'writeAllowed'>): number | null {
  if (effectiveWrite(prev) === effectiveWrite({ ...prev, ...next })) return prev.epoch;
  return prev.epoch >= INT31_MAX ? null : prev.epoch + 1;
}

export type Counters = { readonly openings: number; readonly operations: number; readonly chargedBytes: number };
export type ChargeDecision =
  | { readonly status: 'ok'; readonly next: Counters; readonly delta: number }
  | Refusal<'budget-exhausted' | 'bounds'>;

/** Cap check for one fresh operation; no refunds exist, so a refusal leaves the counters unchanged. */
export function decideCharge(c: Counters, kind: string): ChargeDecision {
  const sane = [c.openings, c.operations, c.chargedBytes].every((n) => Number.isSafeInteger(n) && n >= 0);
  if (!sane || (kind !== 'opening' && kind !== 'decision')) return { status: 'refused', reason: 'bounds' };
  const opening = kind === 'opening';
  const delta = BUDGET_CAPS.operationBytes + (opening ? BUDGET_CAPS.openingExtraBytes : 0);
  const next: Counters = {
    openings: c.openings + (opening ? 1 : 0), operations: c.operations + 1, chargedBytes: c.chargedBytes + delta,
  };
  if (next.openings > BUDGET_CAPS.openings || next.operations > BUDGET_CAPS.operations || next.chargedBytes > BUDGET_CAPS.chargedBytes)
    return { status: 'refused', reason: 'budget-exhausted' };
  return { status: 'ok', next, delta };
}

type MountRow = typeof fxMount.$inferSelect;
const sortedG = (g: G): GEntry[] => [...g].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

/** Compare exact original grants to the (locked) current rows; never substitutes a current grant. */
export function classifyMounts(original: G, rows: readonly (MountRow | undefined)[]): LockedMounts {
  const mounts = sortedG(original);
  let disposition: MountDisposition = 'matching';
  mounts.forEach((g, i) => {
    const r = rows[i];
    if (r === undefined) { disposition = 'unavailable'; return; }
    const same = r.attachmentId === g[0] && r.releaseId === g[1] && r.releaseEpoch === g[2] && r.grantId === g[3] && r.grantEpoch === g[4] && r.enabled;
    if (!same && disposition === 'matching') disposition = 'revoked-or-mismatch';
  });
  return { disposition, mounts };
}

/* ------------------------------------------------------------------------------------------ permission port */

const toPermission = (r: typeof fxPermission.$inferSelect): Permission => ({
  ownerId: r.ownerId as OwnerId, enabled: r.enabled, readAllowed: r.readAllowed, writeAllowed: r.writeAllowed, epoch: r.epoch,
});

/** Current exact row or null; a read-only permission stays visible. Plain read, no lock. */
export async function readPermission(tx: Transaction, ownerId: OwnerId): Promise<Permission | null> {
  const rows = await db(tx).select().from(fxPermission).where(eq(fxPermission.ownerId, ownerId));
  if (rows.length > 1) return fail('corrupt-retained');
  return rows[0] === undefined ? null : toPermission(rows[0]);
}

/** FOR UPDATE owner permission: first lock of the write path. */
export async function lockPermission(tx: Transaction, ownerId: OwnerId): Promise<Permission | null> {
  const rows = await db(tx).select().from(fxPermission).where(eq(fxPermission.ownerId, ownerId)).for('update');
  if (rows.length > 1) return fail('corrupt-retained');
  mark(tx, `perm:${ownerId}`);
  return rows[0] === undefined ? null : toPermission(rows[0]);
}

export type PermissionChange = { readonly enabled: boolean; readonly readAllowed: boolean; readonly writeAllowed: boolean };
export type PermissionMutation =
  | { readonly status: 'ok'; readonly permission: Permission; readonly epochChanged: boolean }
  | Absent
  | Refusal<'invalid-flags' | 'epoch-capacity'>;

/**
 * The only fixture authority mutation: takes (or re-takes) the owner FOR UPDATE lock in the same transaction, then
 * updates flags and bumps the epoch only when effective write authority changes. Mount/grant rows are never
 * written here; grant mutation is out of this port's ownership.
 */
export async function mutatePermission(tx: Transaction, ownerId: OwnerId, change: PermissionChange): Promise<PermissionMutation> {
  const prev = await lockPermission(tx, ownerId);
  if (prev === null) return { status: 'absent' };
  if ((change.readAllowed || change.writeAllowed) && !change.enabled) return { status: 'refused', reason: 'invalid-flags' };
  const epoch = nextEpoch(prev, change);
  if (epoch === null) return { status: 'refused', reason: 'epoch-capacity' };
  await db(tx).update(fxPermission).set({ ...change, epoch }).where(eq(fxPermission.ownerId, ownerId));
  return { status: 'ok', permission: { ownerId, ...change, epoch }, epochChanged: epoch !== prev.epoch };
}

/* ------------------------------------------------------------------------------------------ manifest port */

const OWNER_RE = /^fixture-([ab])-([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;
const manifestOfOwner = (ownerId: string): { label: 'A' | 'B'; manifestId: UUID } | null => {
  const m = OWNER_RE.exec(ownerId);
  return m === null ? null : { label: (m[1] as string).toUpperCase() as 'A' | 'B', manifestId: m[2] as UUID };
};

/** Owner/key/kind must be in the allowlist retained (digest-verified) in the owner's seed record; unknown refuses. */
export async function assertManifest(tx: Transaction, ownerId: OwnerId, clientKey: string, kind: string): Promise<ManifestDecision> {
  const rows = await db(tx).select().from(fxCatalogue).where(eq(fxCatalogue.ownerId, ownerId));
  if (rows.length > 1) return fail('corrupt-retained');
  const row = rows[0];
  if (row === undefined) return { status: 'refused', reason: 'not-in-manifest' };
  const rec = decodeCatalogue({ canonical: row.seedCanonical, sha256: row.seedSha as Exact['sha256'] }).value;
  if (rec[1] !== ownerId) return fail('corrupt-retained');
  const entry = rec[14].find((k) => k[0] === clientKey);
  if (entry === undefined) return { status: 'refused', reason: 'not-in-manifest' };
  return entry[1] === kind ? { status: 'ok', value: true } : { status: 'refused', reason: 'kind-not-allowed' };
}

/* ------------------------------------------------------------------------------------------ setup selection */

const MAX_PROMPT = 24000;
type OpeningRequest = {
  prompt: string | null; presetId: string | null; preparedD: unknown; customPrompt: string | null;
  profile: unknown; invention: Invention;
};
const scalarOk = (s: unknown, max: number): s is string =>
  typeof s === 'string' && s.length >= 1 && s.length <= max && s.trim() !== '' && !s.includes('\u0000') && !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s);

/** Strict parse of narrative.request.v1/opening.v1 over the exact canonical; any deviation is refused-shape. */
function parseOpening(command: Exact): OpeningRequest {
  if (createHash('sha256').update(command.canonical, 'utf8').digest('hex') !== command.sha256) return fail('refused-shape');
  let t: unknown;
  try { t = JSON.parse(command.canonical); } catch { return fail('refused-shape'); }
  if (!Array.isArray(t) || t.length !== 4 || t[0] !== 'narrative.request.v1' || t[1] !== 'opening.v1') return fail('refused-shape');
  const src: unknown = t[2];
  const h: unknown = t[3];
  if (!Array.isArray(src)) return fail('refused-shape');
  let hints: { profile: unknown; invention: Invention } = { profile: undefined, invention: undefined };
  if (h !== null) {
    if (!Array.isArray(h) || h.length !== 2) return fail('refused-shape');
    const inv: unknown = h[1];
    if (inv !== null && inv !== 'original' && inv !== 'source-bound') return fail('refused-shape');
    hints = { profile: h[0] === null ? undefined : h[0], invention: inv === null ? undefined : inv };
  }
  const base = { ...hints, prompt: null, presetId: null, preparedD: null, customPrompt: null };
  if (src[0] === 'prompt' && src.length === 2 && scalarOk(src[1], MAX_PROMPT)) return { ...base, prompt: src[1] };
  if (src[0] === 'prepared' && src.length === 4 && scalarOk(src[1], 200) && (src[3] === null || scalarOk(src[3], MAX_PROMPT)))
    return { ...base, presetId: src[1], preparedD: src[2], customPrompt: src[3] as string | null };
  return fail('refused-shape');
}

/**
 * Immutable-catalogue setup selection. Order: actor/manifest/owner -> preset/profile validation -> current
 * permission -> mount row, all BEFORE any id allocation or charge. Unknown selector refuses; no fallback. Fresh ids
 * are generated only after every validation passed (reserved once in the returned immutable setup).
 */
export function createSelectSetup(authenticateActor: (actor: unknown) => OwnerId | null) {
  return async function selectSetup(tx: Transaction, actor: Actor, command: Exact, scopeIds: readonly [string, UUID, UUID, UUID]): Promise<SetupSelection> {
    const ownerId = authenticateActor(actor);
    if (ownerId === null || scopeIds[0] !== ownerId) return { status: 'refused', reason: 'denied' };
    const req = parseOpening(command);
    const owner = manifestOfOwner(ownerId);
    if (owner === null) return { status: 'refused', reason: 'manifest' };
    if (req.presetId !== null && req.presetId !== 'fixture-harbor') return { status: 'refused', reason: 'preset-unknown' };
    try { selectProfile(req.profile); } catch { return { status: 'refused', reason: 'preset-unknown' }; }
    const perm = authorizePermission(await readPermission(tx, ownerId), { need: 'write' });
    if (perm.status !== 'ok') return { status: 'refused', reason: perm.status === 'absent' ? 'manifest' : 'denied' };
    let fixture;
    try { fixture = await readFixture(db(tx), owner.manifestId); } catch { return { status: 'refused', reason: 'manifest' }; }
    const seed = fixture.owners[owner.label];
    if (seed.ownerId !== ownerId) return { status: 'refused', reason: 'manifest' };
    let preparedD = null;
    if (req.presetId !== null) {
      preparedD = parseD(req.preparedD);
      if (preparedD === null) return { status: 'refused', reason: 'preset-unknown' };
    }
    const mountRows = await db(tx).select().from(fxMount).where(eq(fxMount.ownerId, ownerId));
    if (mountRows.length > 1) return fail('corrupt-retained');
    const mounted = seed.mount !== null;
    const mr = mountRows[0];
    if (mounted && (mr === undefined || !mr.enabled)) return { status: 'refused', reason: 'grants-unavailable' };
    const grants: G = mounted && mr !== undefined ? [[mr.attachmentId as UUID, mr.releaseId as UUID, mr.releaseEpoch, mr.grantId as UUID, mr.grantEpoch]] : [];
    const e = () => ({ slotId: randomUUID() as UUID, versionId: randomUUID() as UUID, documentId: randomUUID() as UUID });
    const prepared = req.presetId !== null;
    const setup = buildSetup({
      scope: scopeIds, reservedSceneId: randomUUID() as UUID, permissionEpoch: perm.permission.epoch, budgetId: owner.manifestId,
      libraryId: randomUUID() as UUID, storageScopeId: randomUUID() as UUID, intentId: randomUUID() as UUID,
      genesisRootId: randomUUID() as UUID, attachmentSetId: randomUUID() as UUID, storyAttachmentId: randomUUID() as UUID,
      catalogueF: seed.catalogueF, profile: req.profile, variant: prepared ? 'prepared' : 'prompt',
      selectedPreparedD: preparedD, invention: req.invention, hasCustomPrompt: req.customPrompt !== null,
      mapSource: mounted ? 'mounted' : 'local', grants,
      entries: {
        settings: e(), map: e(),
        ...(!prepared || req.customPrompt !== null ? { premise: e() } : {}),
        ...(prepared ? { start: e() } : {}),
      },
    });
    return { status: 'ok', value: { setup, grants } };
  };
}

/* ------------------------------------------------------------------------------------------ budget charge */

/** ownerKey is the owner/key pair joined by NUL: `${ownerId}\u0000${clientKey}`. */
export const ownerKeyOf = (ownerId: string, clientKey: string): string => `${ownerId}\u0000${clientKey}`;

/**
 * Charges exactly once for a FRESH owner/key; must be the last lock before the operation insert. A replay (the
 * operation row for owner/key already exists, read via the compiled scoped lookup) never charges or writes.
 * Refusals leave the counters unchanged. Requires the owner permission lock held first in this tx.
 */
export async function charge(tx: Transaction, ownerKey: string, kind: string, setup: Exact & { readonly value: readonly unknown[] }): Promise<ChargeResult> {
  const [ownerId, clientKey, extra] = ownerKey.split('\u0000');
  if (ownerId === undefined || clientKey === undefined || extra !== undefined) return { status: 'refused', reason: 'bounds' };
  const owner = manifestOfOwner(ownerId);
  const scope = setup.value[1];
  const budgetId = setup.value[4];
  if (owner === null || !Array.isArray(scope) || scope[0] !== ownerId || budgetId !== owner.manifestId) return { status: 'refused', reason: 'bounds' };
  if (!has(tx, `perm:${ownerId}`)) return fail('refused-shape'); // budget lock is last, after the owner lock
  if (has(tx, `charged:${ownerKey}`)) return { status: 'refused', reason: 'bounds' }; // never twice in one tx
  const rows = await db(tx).select().from(fxBudget).where(eq(fxBudget.manifestId, owner.manifestId)).for('update'); // LAST lock
  mark(tx, 'budget');
  const b = rows[0];
  if (rows.length !== 1 || b === undefined) return fail('corrupt-retained');
  const prior = await lookupOperationByClientKey(tx, ownerId, clientKey);
  if (prior.status === 'ok') return { status: 'ok', value: { chargedBytes: b.chargedBytes } }; // replay: no charge, no write
  const d = decideCharge(b, kind);
  if (d.status !== 'ok') return d;
  const upd = await db(tx).update(fxBudget).set(d.next).where(and(
    eq(fxBudget.manifestId, owner.manifestId), eq(fxBudget.openings, b.openings), eq(fxBudget.operations, b.operations), eq(fxBudget.chargedBytes, b.chargedBytes),
  )).returning({ id: fxBudget.manifestId });
  if (upd.length !== 1) return fail('corrupt-retained'); // lock held: a miss means drift, not a retry
  mark(tx, `charged:${ownerKey}`);
  return { status: 'ok', value: { chargedBytes: d.next.chargedBytes } };
}

/* ------------------------------------------------------------------------------------------ mounts */

/**
 * Locks the exact ORIGINAL grants in sorted attachment-UUID order (FOR UPDATE) and classifies them. The returned
 * mounts are always the original binding's grants; a changed/revoked current grant is reported, never substituted.
 */
export async function lockMounts(tx: Transaction, binding: Binding): Promise<LockedMounts> {
  const ownerId = binding.operation.ownerId;
  if (!has(tx, `perm:${ownerId}`)) return fail('refused-shape');
  const original = sortedG(binding.originalGrants);
  const rows: (MountRow | undefined)[] = [];
  for (const g of original) {
    const r = await db(tx).select().from(fxMount).where(and(eq(fxMount.ownerId, ownerId), eq(fxMount.grantId, g[3]))).for('update');
    if (r.length > 1) return fail('corrupt-retained');
    rows.push(r[0]);
  }
  mark(tx, 'mounts');
  return classifyMounts(original, rows);
}

/** Injected-actor composition of this module's ports (the rest of ComponentPorts belongs to later tasks). */
export function createAuthorityPorts(authenticateActor: (actor: unknown) => OwnerId | null) {
  return { readPermission, lockPermission, selectSetup: createSelectSetup(authenticateActor), assertManifest, charge, lockMounts } as const;
}

