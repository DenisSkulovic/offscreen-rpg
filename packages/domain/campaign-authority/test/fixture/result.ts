/* TEST-ONLY fixture result-chain persistence (D04-E1-12.T01; CUSTODY 4.1 `complete`, 4.2 Body/Seal/Result/
   refused_candidate). Implements the SQL half of the server ResultStore over an injected drizzle tx on fx_custody:
   one UPDATE writes body+seal+result and stage open->sealed with exactly one affected row; refused_candidate is a
   separate nullable slot written only when no body/seal/result/prepared exist. Rights/custody loading, closed event
   classification, event append and view bump belong to earlier Changes and are injected through ResultStoreBase.
   SQL is source-reviewed only (no database in this proof). */
import { and, eq, sql } from 'drizzle-orm';
import type { UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { decodeExact } from '../../dist/server/codec.js';
import type { Encoded, Exact } from '../../dist/server/codec.js';
import { fail } from '../../dist/server/errors.js';
import type { ResultFacts, ResultIds, ResultStore, Retained } from '../../dist/server/result.js';
import type { CustodyState } from '../../dist/server/transitions.js';
import { parseCapture, parsePlan, parseInvocation, parseDispatch, parseSettlement } from '../../dist/server/tuples.js';
import type { Capture, Plan, Scope } from '../../dist/server/tuples.js';
import type { Row } from '../../dist/server/bounds.js';
import { checkColumnOctets } from '../../dist/server/bounds.js';
import type { CustodyRow, FixtureTx } from './evidence.js';
import { fxCustody } from './schema.js';

const KIB = 1024;

/** Supplied by the earlier Changes' fixture stores (evidence/authority/membership), not re-implemented here. */
export type ResultStoreBase = Pick<ResultStore, 'lockPermission' | 'lockMounts' | 'allocateIds' | 'classifyCompleted' | 'classifyInvalidCandidate' | 'appendEvent' | 'casRetainWithFence' | 'bumpCampaignView'> & {
  /** Locked operation + custody read: CustodyState, retained capture bytes and whole-row projection. */
  loadCustody(tx: FixtureTx, scope: Scope): Promise<{ readonly custody: CustodyState; readonly capture: Exact; readonly operationRow: Row }>;
};

const pairOf = (id: string | null, canonical: string | null, sha: string | null): Retained | null => {
  if (id === null && canonical === null && sha === null) return null;
  if (id === null || canonical === null || sha === null) return fail('corrupt-retained');
  return { id: id as UUID, canonical, sha256: sha as Retained['sha256'] };
};
const encodedOrNull = <T>(r: Retained | null, parser: Parameters<typeof decodeExact<T>>[1], max: number): Encoded<T> | null => (r === null ? null : decodeExact(r, parser, max));
const fOrNull = (r: Retained | null): [UUID, Retained['sha256']] | null => (r === null ? null : [r.id, r.sha256]);
const expectOneAffected = (rows: readonly unknown[]): void => { if (rows.length !== 1) fail('corrupt-retained'); };

async function lockCustody(tx: FixtureTx, scope: Scope): Promise<CustodyRow> {
  const rows = await tx.select().from(fxCustody).where(eq(fxCustody.operationId, scope[2])).for('update');
  const row = rows[0];
  if (rows.length !== 1 || row === undefined) return fail('corrupt-retained');
  if (row.ownerId !== scope[0]) return fail('refused-shape');
  return row;
}

export function createResultStore(base: ResultStoreBase): (tx: FixtureTx) => ResultStore {
  return (fxTx) => ({
    lockPermission: base.lockPermission,
    lockMounts: base.lockMounts,
    allocateIds: base.allocateIds,
    classifyCompleted: base.classifyCompleted,
    classifyInvalidCandidate: base.classifyInvalidCandidate,
    appendEvent: base.appendEvent,
    casRetainWithFence: base.casRetainWithFence,
    bumpCampaignView: base.bumpCampaignView,

    async lockAndLoad(_tx, scope): Promise<ResultFacts> {
      const { custody, capture, operationRow } = await base.loadCustody(fxTx, scope);
      const row = await lockCustody(fxTx, scope);
      if (row.stageId !== custody.stageId || (row.fence !== 0 && row.fence !== 1)) return fail('corrupt-retained');
      const plan = decodeExact({ canonical: row.planCanonical, sha256: row.planSha as Retained['sha256'] }, parsePlan, 8 * KIB) as Encoded<Plan>;
      const cap = decodeExact(capture, parseCapture, 64 * KIB) as Encoded<Capture>;
      const inv = pairOf(row.invocationId, row.invocationCanonical, row.invocationSha);
      const dis = pairOf(row.dispatchId, row.dispatchCanonical, row.dispatchSha);
      const set = pairOf(row.settlementId, row.settlementCanonical, row.settlementSha);
      return {
        custody,
        plan,
        planF: [row.planId as UUID, plan.sha256],
        capture: cap,
        runId: row.runId as UUID | null,
        fence: row.fence,
        invocation: encodedOrNull(inv, parseInvocation, 4 * KIB),
        invocationF: fOrNull(inv),
        dispatch: encodedOrNull(dis, parseDispatch, 4 * KIB),
        dispatchF: fOrNull(dis),
        settlement: encodedOrNull(set, parseSettlement, 4 * KIB),
        settlementF: fOrNull(set),
        body: pairOf(row.bodyId, row.bodyCanonical, row.bodySha),
        seal: pairOf(row.sealId, row.sealCanonical, row.sealSha),
        result: pairOf(row.resultId, row.resultCanonical, row.resultSha),
        refused: pairOf(row.refusedId, row.refusedCanonical, row.refusedSha),
        preparedPresent: row.preparedId !== null,
        operationRow,
      };
    },

    async freezeChain(tx, p) {
      checkColumnOctets(p.body.canonical, 64 * KIB);
      checkColumnOctets(p.seal.canonical, 4 * KIB);
      checkColumnOctets(p.result.canonical, 4 * KIB);
      const done = await (tx as unknown as FixtureTx)
        .update(fxCustody)
        .set({
          bodyId: p.body.id, bodyCanonical: p.body.canonical, bodySha: p.body.sha256,
          sealId: p.seal.id, sealCanonical: p.seal.canonical, sealSha: p.seal.sha256,
          resultId: p.result.id, resultCanonical: p.result.canonical, resultSha: p.result.sha256,
          stageState: 'sealed',
        })
        .where(and(
          eq(fxCustody.operationId, p.scope[2]),
          eq(fxCustody.stageId, p.stageId),
          sql`${fxCustody.stageState} = 'open'`,
          sql`${fxCustody.bodyId} IS NULL AND ${fxCustody.sealId} IS NULL AND ${fxCustody.resultId} IS NULL AND ${fxCustody.preparedId} IS NULL AND ${fxCustody.refusedId} IS NULL`,
          sql`${fxCustody.terminalEventId} IS NULL`,
          sql`${fxCustody.effectState} IN ('none', 'settled')`,
        ))
        .returning({ id: fxCustody.operationId });
      expectOneAffected(done);
      return { status: 'stored', record: true };
    },

    async storeRefusedCandidate(tx, p) {
      checkColumnOctets(p.refused.canonical, 64 * KIB);
      const done = await (tx as unknown as FixtureTx)
        .update(fxCustody)
        .set({ refusedId: p.refused.id, refusedCanonical: p.refused.canonical, refusedSha: p.refused.sha256 })
        .where(and(
          eq(fxCustody.operationId, p.scope[2]),
          sql`${fxCustody.refusedId} IS NULL AND ${fxCustody.bodyId} IS NULL AND ${fxCustody.sealId} IS NULL AND ${fxCustody.resultId} IS NULL AND ${fxCustody.preparedId} IS NULL`,
          sql`${fxCustody.stageState} = 'open'`,
        ))
        .returning({ id: fxCustody.operationId });
      expectOneAffected(done);
      return { status: 'stored', record: true };
    },
  });
}
export type { ResultIds };
