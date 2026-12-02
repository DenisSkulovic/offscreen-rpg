import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '@offscreen/db';
import type { ObservationEvidence, PartialFacts } from '../../../src/contracts.js';
import {
  emptyPartialFacts,
  establishGenerationClaimInTransaction,
  mergeCompatiblePartialFacts,
  type ClaimObservationInput,
  type ClaimOwner,
} from '../../../src/settlement/generation-claims.js';
import { sha256CanonicalJson } from '../../../src/encoding.js';
import { inferenceGenerationClaim } from '../../../src/schema/allocations.js';
import { inferenceAttempt } from '../../../src/schema/operations.js';

const WIRE_HASH = 'b'.repeat(64);
const OBS_DIGEST_A = 'a'.repeat(64);
const OBS_DIGEST_B = 'c'.repeat(64);
const ISSUER_A = 'openai';
const ISSUER_B = 'anthropic';
const GEN_ID = 'fixture-generation-id-001';

const ATTEMPT_A = '00000000-0000-4000-8000-000000000002';
const ATTEMPT_B = '00000000-0000-4000-8000-000000000003';
const LEGACY_ATTEMPT = '00000000-0000-4000-8000-000000000099';

function partialFacts(overrides: Partial<PartialFacts> = {}): PartialFacts {
  return {
    ...emptyPartialFacts(),
    issuer: ISSUER_A,
    externalGenerationId: GEN_ID,
    reportedModel: 'fixture-model-v1',
    reportedProvider: 'fixture-provider',
    inputTokens: 12,
    generatedTokens: 6,
    totalTokens: 18,
    chargedMicrousd: '2400',
    costLexeme: 'fixture.lexeme',
    ...overrides,
  };
}

function observationEvidence(
  digest: string,
  attemptId: string,
): ObservationEvidence {
  return {
    transport: 'completion',
    wireHash: WIRE_HASH,
    attemptId,
    observationDigest: digest,
  };
}

function claimInput(
  attemptId: string,
  digest: string,
  partial: PartialFacts,
  issuer = ISSUER_A,
  generationId = GEN_ID,
): ClaimObservationInput {
  return {
    issuer,
    externalGenerationId: generationId,
    partial,
    observation: observationEvidence(digest, attemptId),
    attemptMutation: { attemptId, expectedRevision: 1 },
  };
}

type ClaimRow = Readonly<{
  issuerNamespace: string;
  externalGenerationId: Buffer;
  legacyAttemptId: string | null;
  attemptId: string | null;
  observedAt: Date;
  provenance: unknown;
  correlationHash: string;
}>;

type AttemptRow = {
  id: string;
  revision: number;
  partialEvidence: unknown;
  conflictEvidence: unknown;
};

type ClaimStore = {
  claims: ClaimRow[];
  attempts: Map<string, AttemptRow>;
  writes: number;
};

function idBuffer(id: string): Buffer {
  return Buffer.from(id, 'utf8');
}

function claimRowToSelect(row: ClaimRow) {
  return { ...row };
}

function createClaimsTx(
  store: ClaimStore,
  context: { issuer: string; externalGenerationId: string; owner: ClaimOwner },
): Transaction {
  let generationClaimSelectIndex = 0;
  return {
    select: () => ({
      from: (table: unknown) => {
        if (table === inferenceGenerationClaim) {
          return {
            where: () => ({
              limit: async () => {
                generationClaimSelectIndex += 1;
                if (generationClaimSelectIndex === 1) {
                  const idBuf = idBuffer(context.externalGenerationId);
                  return store.claims
                    .filter(
                      (row) =>
                        row.issuerNamespace === context.issuer &&
                        row.externalGenerationId.equals(idBuf),
                    )
                    .map(claimRowToSelect);
                }
                if (generationClaimSelectIndex === 2) {
                  const owner = context.owner;
                  return store.claims
                    .filter((row) =>
                      owner.axis === 'attempt'
                        ? row.attemptId === owner.attemptId
                        : row.legacyAttemptId === owner.legacyAttemptId,
                    )
                    .map(claimRowToSelect);
                }
                return [];
              },
            }),
          };
        }
        if (table === inferenceAttempt) {
          return {
            where: () => ({
              limit: async () => {
                const owner = context.owner;
                const attemptId =
                  owner.axis === 'attempt' ? owner.attemptId : '';
                const row = store.attempts.get(attemptId);
                if (!row) {
                  return [];
                }
                return [{ partialEvidence: row.partialEvidence }];
              },
            }),
          };
        }
        throw new Error('unexpected_select_table');
      },
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => ({
        returning: async () => {
          if (table !== inferenceGenerationClaim) {
            throw new Error('unexpected_insert_table');
          }
          store.writes += 1;
          const row: ClaimRow = {
            issuerNamespace: String(values.issuerNamespace),
            externalGenerationId: values.externalGenerationId as Buffer,
            legacyAttemptId: (values.legacyAttemptId as string | null) ?? null,
            attemptId: (values.attemptId as string | null) ?? null,
            observedAt: new Date(),
            provenance: values.provenance,
            correlationHash: String(values.correlationHash),
          };
          store.claims.push(row);
          return [{ correlationHash: row.correlationHash }];
        },
      }),
    }),
    update: (table: unknown) => ({
      set: (fields: Record<string, unknown>) => ({
        where: () => ({
          returning: async () => {
            store.writes += 1;
            if (table === inferenceAttempt) {
              const mutation = context.owner;
              if (mutation.axis !== 'attempt') {
                throw new Error('unexpected_attempt_update');
              }
              const row = store.attempts.get(mutation.attemptId);
              if (!row) {
                return [];
              }
              if ('partialEvidence' in fields) {
                row.partialEvidence = fields.partialEvidence;
              }
              if ('conflictEvidence' in fields) {
                row.conflictEvidence = fields.conflictEvidence;
              }
              return [{ revision: row.revision }];
            }
            throw new Error('unexpected_update_table');
          },
        }),
      }),
    }),
  } as unknown as Transaction;
}

function seedAttempt(store: ClaimStore, attemptId: string, partial: PartialFacts | null) {
  store.attempts.set(attemptId, {
    id: attemptId,
    revision: 1,
    partialEvidence: partial,
    conflictEvidence: null,
  });
}

function seedClaim(
  store: ClaimStore,
  owner: ClaimOwner,
  issuer: string,
  generationId: string,
  correlationHash: string,
) {
  store.claims.push({
    issuerNamespace: issuer,
    externalGenerationId: idBuffer(generationId),
    attemptId: owner.axis === 'attempt' ? owner.attemptId : null,
    legacyAttemptId: owner.axis === 'legacy' ? owner.legacyAttemptId : null,
    observedAt: new Date(),
    provenance: { schemaVersion: 1 },
    correlationHash,
  });
}

test('mergeCompatiblePartialFacts fills only absent compatible fields', () => {
  const existing = partialFacts({
    inputTokens: null,
    chargedMicrousd: '1000',
    reportedModel: 'fixture-model-v1',
  });
  const incoming = partialFacts({
    inputTokens: 50,
    chargedMicrousd: '1000',
    reportedModel: 'fixture-model-v1',
  });
  const merged = mergeCompatiblePartialFacts(existing, incoming);
  assert.equal(merged.kind, 'ok');
  if (merged.kind !== 'ok') return;
  assert.equal(merged.merged.inputTokens, 50);
  assert.equal(merged.merged.chargedMicrousd, '1000');
});

test('mergeCompatiblePartialFacts rejects conflicting known fields', () => {
  const existing = partialFacts({ inputTokens: 10 });
  const incoming = partialFacts({ inputTokens: 11 });
  assert.deepEqual(mergeCompatiblePartialFacts(existing, incoming), {
    kind: 'conflict',
  });
});

test('establishGenerationClaim inserts first owner receipt row', async () => {
  const store: ClaimStore = { claims: [], attempts: new Map(), writes: 0 };
  seedAttempt(store, ATTEMPT_A, null);
  const owner: ClaimOwner = { axis: 'attempt', attemptId: ATTEMPT_A };
  const input = claimInput(ATTEMPT_A, OBS_DIGEST_A, partialFacts());
  const tx = createClaimsTx(store, {
    issuer: input.issuer,
    externalGenerationId: input.externalGenerationId,
    owner,
  });
  const result = await establishGenerationClaimInTransaction(tx, owner, input);
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') return;
  assert.equal(result.value.kind, 'inserted');
  assert.equal(store.claims.length, 1);
  assert.equal(store.claims[0]!.attemptId, ATTEMPT_A);
});

test('same owner and generation id is owned duplicate without second insert', async () => {
  const store: ClaimStore = { claims: [], attempts: new Map(), writes: 0 };
  const owner: ClaimOwner = { axis: 'attempt', attemptId: ATTEMPT_A };
  const hash = 'd'.repeat(64);
  seedAttempt(store, ATTEMPT_A, partialFacts());
  seedClaim(store, owner, ISSUER_A, GEN_ID, hash);
  const input = claimInput(ATTEMPT_A, OBS_DIGEST_B, partialFacts());
  const tx = createClaimsTx(store, {
    issuer: input.issuer,
    externalGenerationId: input.externalGenerationId,
    owner,
  });
  const result = await establishGenerationClaimInTransaction(tx, owner, input);
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') return;
  assert.equal(result.value.kind, 'owned');
  assert.equal(result.value.correlationHash, hash);
  assert.equal(store.claims.length, 1);
  assert.ok(store.writes <= 1);
});

test('header or receipt conflict does not replace the original claim row', async () => {
  const store: ClaimStore = { claims: [], attempts: new Map(), writes: 0 };
  const owner: ClaimOwner = { axis: 'attempt', attemptId: ATTEMPT_A };
  seedAttempt(store, ATTEMPT_A, null);
  seedClaim(store, owner, ISSUER_A, GEN_ID, 'e'.repeat(64));
  const conflicting = claimInput(
    ATTEMPT_A,
    OBS_DIGEST_A,
    partialFacts({ externalGenerationId: null, issuer: null }),
    ISSUER_A,
    'other-generation-id',
  );
  const tx = createClaimsTx(store, {
    issuer: conflicting.issuer,
    externalGenerationId: conflicting.externalGenerationId,
    owner,
  });
  const beforeClaims = store.claims.length;
  const result = await establishGenerationClaimInTransaction(tx, owner, conflicting);
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') return;
  assert.equal(result.value.kind, 'conflict');
  assert.equal(result.value.code, 'receipt-conflict');
  assert.equal(store.claims.length, beforeClaims);
});

test('conflicting content or second owner stays unresolved', async () => {
  const store: ClaimStore = { claims: [], attempts: new Map(), writes: 0 };
  seedAttempt(store, ATTEMPT_A, partialFacts());
  seedAttempt(store, ATTEMPT_B, null);
  const firstOwner: ClaimOwner = { axis: 'attempt', attemptId: ATTEMPT_A };
  seedClaim(store, firstOwner, ISSUER_A, GEN_ID, 'f'.repeat(64));
  const secondOwner: ClaimOwner = { axis: 'attempt', attemptId: ATTEMPT_B };
  const input = claimInput(ATTEMPT_B, OBS_DIGEST_A, partialFacts());
  const tx = createClaimsTx(store, {
    issuer: input.issuer,
    externalGenerationId: input.externalGenerationId,
    owner: secondOwner,
  });
  const result = await establishGenerationClaimInTransaction(tx, secondOwner, input);
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') return;
  assert.equal(result.value.kind, 'conflict');
  assert.equal(result.value.code, 'receipt-conflict');
  assert.equal(store.claims.length, 1);
  assert.equal(store.claims[0]!.attemptId, ATTEMPT_A);
});

test('legacy collision cannot own the receipt under a new attempt', async () => {
  const store: ClaimStore = { claims: [], attempts: new Map(), writes: 0 };
  const legacyOwner: ClaimOwner = { axis: 'legacy', legacyAttemptId: LEGACY_ATTEMPT };
  seedClaim(store, legacyOwner, ISSUER_A, GEN_ID, '1'.repeat(64));
  const attemptOwner: ClaimOwner = { axis: 'attempt', attemptId: ATTEMPT_A };
  seedAttempt(store, ATTEMPT_A, null);
  const input = claimInput(ATTEMPT_A, OBS_DIGEST_A, partialFacts());
  const tx = createClaimsTx(store, {
    issuer: input.issuer,
    externalGenerationId: input.externalGenerationId,
    owner: attemptOwner,
  });
  const result = await establishGenerationClaimInTransaction(tx, attemptOwner, input);
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') return;
  assert.equal(result.value.kind, 'conflict');
  assert.equal(store.claims[0]!.legacyAttemptId, LEGACY_ATTEMPT);
});

test('same generation id and issuer survives credential rotation', async () => {
  const store: ClaimStore = { claims: [], attempts: new Map(), writes: 0 };
  const owner: ClaimOwner = { axis: 'attempt', attemptId: ATTEMPT_A };
  const hash = '2'.repeat(64);
  seedAttempt(store, ATTEMPT_A, partialFacts({ inputTokens: null }));
  seedClaim(store, owner, ISSUER_A, GEN_ID, hash);
  const input = claimInput(
    ATTEMPT_A,
    OBS_DIGEST_B,
    partialFacts({ inputTokens: 12 }),
  );
  const tx = createClaimsTx(store, {
    issuer: input.issuer,
    externalGenerationId: input.externalGenerationId,
    owner,
  });
  const result = await establishGenerationClaimInTransaction(tx, owner, input);
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') return;
  assert.equal(result.value.kind, 'owned');
  assert.equal(result.value.correlationHash, hash);
});

test('unrelated registered issuer uses a different claim key', async () => {
  const store: ClaimStore = { claims: [], attempts: new Map(), writes: 0 };
  seedAttempt(store, ATTEMPT_A, null);
  seedAttempt(store, ATTEMPT_B, null);
  const ownerA: ClaimOwner = { axis: 'attempt', attemptId: ATTEMPT_A };
  const ownerB: ClaimOwner = { axis: 'attempt', attemptId: ATTEMPT_B };
  const inputA = claimInput(ATTEMPT_A, OBS_DIGEST_A, partialFacts(), ISSUER_A);
  const txA = createClaimsTx(store, {
    issuer: inputA.issuer,
    externalGenerationId: inputA.externalGenerationId,
    owner: ownerA,
  });
  const first = await establishGenerationClaimInTransaction(txA, ownerA, inputA);
  assert.equal(first.kind, 'ok');
  const inputB = claimInput(
    ATTEMPT_B,
    OBS_DIGEST_B,
    partialFacts({ issuer: null, externalGenerationId: null }),
    ISSUER_B,
  );
  const txB = createClaimsTx(store, {
    issuer: inputB.issuer,
    externalGenerationId: inputB.externalGenerationId,
    owner: ownerB,
  });
  const second = await establishGenerationClaimInTransaction(txB, ownerB, inputB);
  assert.equal(second.kind, 'ok');
  if (second.kind !== 'ok' || first.kind !== 'ok') return;
  assert.equal(first.value.kind, 'inserted');
  assert.equal(second.value.kind, 'inserted');
  assert.equal(store.claims.length, 2);
  assert.notEqual(first.value.correlationHash, second.value.correlationHash);
});

test('incomplete metering merge persists only when observation is compatible', async () => {
  const store: ClaimStore = { claims: [], attempts: new Map(), writes: 0 };
  const owner: ClaimOwner = { axis: 'attempt', attemptId: ATTEMPT_A };
  seedAttempt(
    store,
    ATTEMPT_A,
    partialFacts({ generatedTokens: null, totalTokens: null }),
  );
  const input = claimInput(
    ATTEMPT_A,
    OBS_DIGEST_A,
    partialFacts({ generatedTokens: 6, totalTokens: 18 }),
  );
  const tx = createClaimsTx(store, {
    issuer: input.issuer,
    externalGenerationId: input.externalGenerationId,
    owner,
  });
  const result = await establishGenerationClaimInTransaction(tx, owner, input);
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') return;
  assert.equal(result.value.kind, 'inserted');
  const attempt = store.attempts.get(ATTEMPT_A);
  assert.ok(attempt);
  assert.equal(
    sha256CanonicalJson(attempt!.partialEvidence),
    sha256CanonicalJson(
      partialFacts({ generatedTokens: 6, totalTokens: 18, inputTokens: 12 }),
    ),
  );
});