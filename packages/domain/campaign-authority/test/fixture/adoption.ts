/* TEST-ONLY fixture publication preparation + adoption (D04-E1-12.T02; CUSTODY 4.1 `preparePublication`/`publish`,
   4.2 Prepared/Handle/Adoption, stage sealed -> adopted). SQL-only over the caller tx on fx_custody/fx_root/fx_revision/
   fx_adoption. preparePublication allocates the original new root/passage ids ONCE and writes only the retained
   Prepared slot: it installs no revision, root or canon and never advances phase or stage. adoptPrepared (same caller
   tx) installs the new revisions, the ordinal+1 root (parent = prior root) and the Adoption record, sets the stage
   sealed -> adopted exactly once and replays idempotently (no second root/ref). Recovery authorization is NOT here.
   SQL is source-reviewed only (no database in this proof). */
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import type { UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { encodeExact } from '../../dist/server/codec.js';
import type { Encoded } from '../../dist/server/codec.js';
import { fail } from '../../dist/server/errors.js';
import type { PortResult, TxContext } from '../../dist/server/ports.js';
import { activeContextBinding } from '../../dist/server/transactions.js';
import { parseAdoption, parseBody, parsePrepared, parseResult, parseSeal } from '../../dist/server/tuples.js';
import type { Adoption, Body, F, Handle, Prepared, Result, V } from '../../dist/server/tuples.js';
import { buildRevision, buildRoot, decodeExact, parseRootMembers } from './codec.js';
import type { RootMember } from './codec.js';
import type { FixtureTx } from './seed.js';
import { fxAdoption, fxCustody, fxRevision, fxRoot } from './schema.js';

const KIB = 1024;
const db = (tx: Transaction): FixtureTx => tx as unknown as FixtureTx;
const FACT_PATH = 'world/fixture-latch.md';
const FACT_TEXT = 'The latch is marked with blue glass.';

type Ids = { readonly newRootId: UUID; readonly passageSlotId: UUID; readonly passageVersionId: UUID };

async function lockedCustody(tx: Transaction, ctx: TxContext, action: 'preparePublication' | 'publish') {
  const bound = activeContextBinding(tx, ctx);
  if (bound === null || (bound.action !== action && !(action === 'publish' && bound.action === 'recoveryPublish'))) return fail('refused-shape');
  const rows = await db(tx).select().from(fxCustody).where(eq(fxCustody.operationId, bound.scope[2])).for('update');
  const row = rows[0];
  if (rows.length !== 1 || row === undefined || row.ownerId !== bound.scope[0]) return fail('corrupt-retained');
  if (row.resultId === null || row.bodyCanonical === null || row.sealCanonical === null) return fail('corrupt-retained');
  return { scope: bound.scope, row };
}

/** Pure + read-only derivation of the new revisions/root from the saved Body and the prior root. */
async function derive(tx: Transaction, body: Body, ids: Ids) {
  const sceneId = body[7];
  const prior = body[3][0];
  const roots = await db(tx).select().from(fxRoot).where(and(eq(fxRoot.libraryId, prior[0]), eq(fxRoot.rootId, prior[1])));
  const priorRoot = roots[0];
  if (roots.length !== 1 || priorRoot === undefined || priorRoot.rootDigest !== prior[2]) return fail('corrupt-retained');
  const members = decodeExact({ canonical: priorRoot.membersCanonical, sha256: priorRoot.membersSha as never }, parseRootMembers, 32 * KIB).value;
  const scopes = await db(tx).select({ s: fxRevision.storageScopeId }).from(fxRevision).where(eq(fxRevision.libraryId, prior[0])).limit(1);
  const storageScopeId = scopes[0]?.s as UUID | undefined;
  if (storageScopeId === undefined) return fail('corrupt-retained');
  const passage = buildRevision({
    libraryId: prior[0], storageScopeId, documentId: sceneId, versionId: ids.passageVersionId, slotId: ids.passageSlotId,
    role: 'passage', path: `story/${sceneId}.md`, payload: JSON.stringify(['fixture-passage.v1', body[12]]),
  });
  const revisions = [passage];
  const added: RootMember[] = [[`story/${sceneId}.md`, 'passage', ids.passageSlotId, ids.passageVersionId, passage.d]];
  const fact = body[13];
  if (fact !== null) {
    const rev = buildRevision({
      libraryId: prior[0], storageScopeId, documentId: fact[0], versionId: fact[2], slotId: fact[1], role: 'fact', path: FACT_PATH, payload: FACT_TEXT,
    });
    revisions.push(rev);
    added.push([FACT_PATH, 'fact', fact[1], fact[2], rev.d]);
  }
  const root = buildRoot(prior[0], ids.newRootId, [...members, ...added], { ordinal: priorRoot.ordinal + 1, parent: [prior[1], prior[2]] });
  return { passage, revisions, root, storageScopeId, priorOrdinal: priorRoot.ordinal };
}

export async function preparePublication(tx: Transaction, ctx: TxContext, result: Encoded<Result>): Promise<PortResult<Encoded<Prepared>>> {
  const { row } = await lockedCustody(tx, ctx, 'preparePublication');
  if (row.stageState !== 'sealed' || row.resultCanonical !== result.canonical || row.resultSha !== result.sha256) return { status: 'mismatch' };
  if (row.preparedId !== null) { // replay: the original immutable row, no allocation
    return { status: 'ok', value: decodeExact({ canonical: row.preparedCanonical as string, sha256: row.preparedSha as never }, parsePrepared, 8 * KIB) };
  }
  const body = decodeExact({ canonical: row.bodyCanonical as string, sha256: row.bodySha as never }, parseBody, 64 * KIB).value;
  const seal = decodeExact({ canonical: row.sealCanonical as string, sha256: row.sealSha as never }, parseSeal, 4 * KIB).value;
  const r = result.value;
  const ids: Ids = { newRootId: randomUUID() as UUID, passageSlotId: randomUUID() as UUID, passageVersionId: randomUUID() as UUID };
  const d = await derive(tx, body, ids);
  const v: V = [d.root.r, body[3][1]];
  const prepared = encodeExact(
    ['narrative.fixture-prepared.v1', r[1], [row.resultId as UUID, result.sha256], r[6], r[7], r[3], r[4], v, r[5], ids.newRootId, ids.passageSlotId, ids.passageVersionId, d.passage.d, seal[5], [row.planId as UUID, row.planSha as never]],
    parsePrepared, 8 * KIB,
  );
  const preparedId = randomUUID() as UUID;
  const done = await db(tx).update(fxCustody)
    .set({ preparedId, preparedCanonical: prepared.canonical, preparedSha: prepared.sha256 })
    .where(and(eq(fxCustody.operationId, r[1][2]), sql`${fxCustody.preparedId} IS NULL`, sql`${fxCustody.stageState} = 'sealed'`, eq(fxCustody.resultId, row.resultId as UUID)))
    .returning({ id: fxCustody.operationId });
  if (done.length !== 1) return fail('corrupt-retained');
  return { status: 'ok', value: prepared };
}

export async function adoptPrepared(tx: Transaction, ctx: TxContext, result: Encoded<Result>, prepared: Encoded<Prepared>): Promise<PortResult<Encoded<Adoption>>> {
  const { scope, row } = await lockedCustody(tx, ctx, 'publish');
  if (row.preparedId === null || row.preparedCanonical !== prepared.canonical || row.preparedSha !== prepared.sha256) return { status: 'mismatch' };
  if (row.resultCanonical !== result.canonical || row.resultSha !== result.sha256) return { status: 'mismatch' };
  const p = prepared.value;
  const body = decodeExact({ canonical: row.bodyCanonical as string, sha256: row.bodySha as never }, parseBody, 64 * KIB).value;
  const d = await derive(tx, body, { newRootId: p[9], passageSlotId: p[10], passageVersionId: p[11] });
  if (d.root.r[2] !== p[7][0][2] || d.passage.d[2] !== p[12][2]) return { status: 'mismatch' };
  const handle: Handle = ['narrative.fixture-handle.v1', p[7][0][0], p[9], p[10], p[11], p[12]];
  const existing = await db(tx).select().from(fxAdoption).where(eq(fxAdoption.operationId, scope[2]));
  const prior = existing[0];
  const build = (): Encoded<Adoption> => encodeExact(
    ['narrative.fixture-adoption.v1', scope, [row.resultId as UUID, result.sha256] as F, [row.preparedId as UUID, prepared.sha256] as F, p[8], p[7], p[12], handle, p[14], p[13]],
    parseAdoption, 8 * KIB,
  );
  if (prior !== undefined) { // exact replay: no new root, revision or ref
    if (row.stageState !== 'adopted' || prior.preparedId !== row.preparedId || prior.newRootId !== p[9]) return fail('corrupt-retained');
    return { status: 'ok', value: decodeExact({ canonical: prior.adoptionCanonical, sha256: prior.adoptionSha as never }, parseAdoption, 8 * KIB) };
  }
  if (row.stageState !== 'sealed') return { status: 'mismatch' };
  const lib = p[7][0][0];
  for (const rev of d.revisions) {
    const ins = await db(tx).insert(fxRevision).values({
      libraryId: lib, documentId: rev.d[1], revisionId: rev.revisionId, generation: 1, versionId: (JSON.parse(rev.canonical) as string[])[6] as UUID,
      storageScopeId: d.storageScopeId, slotId: (JSON.parse(rev.canonical) as string[])[5] as UUID, origin: 'publication',
      role: (JSON.parse(rev.canonical) as string[])[7] as string, path: (JSON.parse(rev.canonical) as string[])[8] as string,
      tupleCanonical: rev.canonical, tupleSha: rev.sha256,
    }).returning({ id: fxRevision.revisionId });
    if (ins.length !== 1) return fail('corrupt-retained');
  }
  const root = await db(tx).insert(fxRoot).values({
    libraryId: lib, ordinal: d.priorOrdinal + 1, rootId: p[9], rootDigest: d.root.r[2], parentOrdinal: d.priorOrdinal, parentRootId: body[3][0][1],
    membersCanonical: d.root.canonical, membersSha: d.root.sha256,
  }).returning({ id: fxRoot.rootId });
  if (root.length !== 1) return fail('corrupt-retained');
  const adoption = build();
  const ado = await db(tx).insert(fxAdoption).values({
    operationId: scope[2], stageId: row.stageId, adoptionId: randomUUID(), resultId: row.resultId as UUID, preparedId: row.preparedId,
    libraryId: lib, newRootId: p[9], documentId: p[8], revisionId: p[12][2], generation: 1,
    adoptionCanonical: adoption.canonical, adoptionSha: adoption.sha256,
  }).returning({ id: fxAdoption.operationId });
  if (ado.length !== 1) return fail('corrupt-retained');
  const stage = await db(tx).update(fxCustody).set({ stageState: 'adopted' })
    .where(and(eq(fxCustody.operationId, scope[2]), sql`${fxCustody.stageState} = 'sealed'`)).returning({ id: fxCustody.operationId });
  if (stage.length !== 1) return fail('corrupt-retained');
  return { status: 'ok', value: adoption };
}

export const adoptionPorts = { preparePublication, adoptPrepared } as const;
export type { Handle };
