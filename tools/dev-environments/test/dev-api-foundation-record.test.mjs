// API-E1-10 T04: table-driven proof of the durable apiFoundation role record
// (pure model + registry compare-and-write + journal checkpoint custody).
// Real temp registries, no cluster, no network. The journal FILE itself is not
// exercised here (API-E1-15 owns real file continuity); only the registry-held
// checkpoint is.
import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  API_FOUNDATION_MAX_JOURNAL_BYTES,
  API_FOUNDATION_MAX_JOURNAL_RECORDS,
  API_FOUNDATION_PHASES,
  ApiFoundationError,
  apiFoundationHoldsExclusiveLane,
  apiFoundationHoldsUnresolvedCustody,
  assertApiFoundationTransition,
  assertApiFoundationWorkerCompatible,
  validateApiFoundationBinding,
  validateApiFoundationJournal,
  validateApiFoundationRecord,
  validateApiFoundationWorkerBinding,
} from '../src/domain/dev-api-foundation.mjs';
import {
  acquireSlotOperationLock,
  compareAndWriteAgentWorker,
  compareAndWriteApiFoundation,
  compareAndWriteOptionalRoles,
  readApiFoundationRecord,
  readExistingRegistryV2,
  registryFilePath,
  writeRegistry,
} from '../src/domain/dev-worktree-registry.mjs';
import { reserveUnattachedEnvironment } from '../src/domain/dev-worktree-allocator.mjs';

const NS_UID = '11111111-1111-4111-8111-111111111111';
const TEMPORAL_ID = '22222222-2222-4222-8222-222222222222';
const DEP_UID = '33333333-3333-4333-8333-333333333333';
const OTHER_UID = '77777777-7777-4777-8777-777777777777';
const WORKER_UID = '55555555-5555-4555-8555-555555555555';
const ATTEMPT = '44444444-4444-4444-8444-444444444444';
const FP = 'a'.repeat(64);
const DIGEST = `sha256:${'b'.repeat(64)}`;
const CFG = `sha256:${'c'.repeat(64)}`;
const MAN = `sha256:${'d'.repeat(64)}`;
const AGENT_FP = 'e'.repeat(64);
const AGENT_DIGEST = `sha256:${'f'.repeat(64)}`;
const BUNDLE = '9'.repeat(64);
const MANIFEST = '8'.repeat(64);
const NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];

const J0 = { device: '64769', inode: '1234', records: 1, bytes: 200, sha256: 'a'.repeat(64) };
const J1 = { device: '64769', inode: '1234', records: 2, bytes: 350, sha256: 'b'.repeat(64) };
const J2 = { device: '64769', inode: '1234', records: 3, bytes: 500, sha256: 'c'.repeat(64) };

const clone = (v) => structuredClone(v);

function binding() {
  const nodes = {};
  for (const n of NODES) nodes[n] = { configId: CFG, manifestDigest: MAN, targetDigest: DIGEST };
  return { ref: `offscreen-dev-workspace:api-foundation-${FP}`, fingerprint: FP, digest: DIGEST, nodes };
}

function workerBinding(overrides = {}) {
  return {
    deploymentUid: WORKER_UID,
    ref: `offscreen-dev-workspace:agent-${AGENT_FP}`,
    digest: AGENT_DIGEST,
    bundleSha256: BUNDLE,
    temporalNamespaceId: TEMPORAL_ID,
    ...overrides,
  };
}

/** A valid agentWorker record whose identity matches workerBinding(). */
function agentRecord(overrides = {}) {
  const nodes = {};
  for (const n of NODES) nodes[n] = { configId: CFG, manifestDigest: MAN, targetDigest: AGENT_DIGEST };
  return {
    version: 1,
    namespaceUid: NS_UID,
    temporalNamespaceId: TEMPORAL_ID,
    deploymentUid: WORKER_UID,
    createAttemptId: ATTEMPT,
    phase: 'active',
    binding: {
      ref: `offscreen-dev-workspace:agent-${AGENT_FP}`,
      fingerprint: AGENT_FP,
      digest: AGENT_DIGEST,
      bundleSha256: BUNDLE,
      nodes,
    },
    desiredReplicas: 1,
    memoryProfile: 'lean',
    manifestSha256: 'f'.repeat(64),
    ...overrides,
  };
}

const base = (phase, extra) => ({
  version: 1,
  phase,
  namespaceUid: NS_UID,
  temporalNamespaceId: TEMPORAL_ID,
  deploymentUid: DEP_UID,
  createAttemptId: ATTEMPT,
  desiredReplicas: 1,
  binding: binding(),
  workerBinding: workerBinding(),
  manifestSha256: MANIFEST,
  journal: clone(J0),
  ...extra,
});

/** Named, valid representative of every phase/sub-shape. */
const R = {
  prepareFirst: () => base('prepare-pending', { deploymentUid: null, binding: null, workerBinding: null, manifestSha256: null }),
  prepareKnown: () => base('prepare-pending'),
  createPending: () => base('create-pending', { deploymentUid: null, manifestSha256: null }),
  parked: () => base('parked', { desiredReplicas: 0 }),
  parkedNoManifest: () => base('parked', { desiredReplicas: 0, manifestSha256: null }),
  activation: () => base('activation-pending'),
  active: () => base('active'),
  parkIncompleteKnown: () => base('park-incomplete'),
  parkIncompleteUnresolved: () => base('park-incomplete', { deploymentUid: null, manifestSha256: null }),
};

function withJournal(record, journal) {
  return { ...clone(record), journal: clone(journal) };
}

const idOf = (error) => error?.id;
const apiErr = (id) => (error) => {
  assert.ok(error instanceof ApiFoundationError, `expected ApiFoundationError, got ${error}`);
  assert.equal(error.id, id);
  return true;
};
const regErr = (id) => (error) => {
  assert.equal(idOf(error), id, `expected id ${id}, got ${idOf(error)}: ${error?.message}`);
  return true;
};

// ----------------------------------------------------------------------------
// Pure record validation
// ----------------------------------------------------------------------------

test('every phase and sub-shape has a valid representative; phases are exactly the six', () => {
  assert.deepEqual([...API_FOUNDATION_PHASES], [
    'prepare-pending', 'create-pending', 'parked', 'activation-pending', 'active', 'park-incomplete',
  ]);
  const covered = new Set();
  for (const [name, make] of Object.entries(R)) {
    assert.doesNotThrow(() => validateApiFoundationRecord(make()), name);
    covered.add(make().phase);
  }
  assert.deepEqual([...covered].sort(), [...API_FOUNDATION_PHASES].sort());
});

test('record validation refuses malformed shapes (table)', () => {
  /** @type {Array<[string, () => any]>} */
  const cases = [
    ['unknown extra key', () => ({ ...R.active(), extra: 1 })],
    ['missing journal', () => { const r = R.active(); delete r.journal; return r; }],
    ['missing binding key (absent is not null)', () => { const r = R.active(); delete r.binding; return r; }],
    ['undefined workerBinding is unknown', () => ({ ...R.active(), workerBinding: undefined })],
    ['undefined deploymentUid is unknown', () => ({ ...R.active(), deploymentUid: undefined })],
    ['undefined manifestSha256 is unknown', () => ({ ...R.active(), manifestSha256: undefined })],
    ['version 2', () => ({ ...R.active(), version: 2 })],
    ['unknown phase', () => ({ ...R.active(), phase: 'running' })],
    ['non-uuid namespaceUid', () => ({ ...R.active(), namespaceUid: 'not-a-uuid' })],
    ['uppercase namespaceUid', () => ({ ...R.active(), namespaceUid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'.toUpperCase() })],
    ['non-uuid temporalNamespaceId', () => ({ ...R.active(), temporalNamespaceId: 'x' })],
    ['non-uuid deploymentUid', () => ({ ...R.active(), deploymentUid: 'x' })],
    ['attempt id not v4', () => ({ ...R.active(), createAttemptId: '44444444-4444-1444-8444-444444444444' })],
    ['attempt id null', () => ({ ...R.active(), createAttemptId: null })],
    ['desiredReplicas 2', () => ({ ...R.active(), desiredReplicas: 2 })],
    ['desiredReplicas string', () => ({ ...R.active(), desiredReplicas: '1' })],
    ['manifest not hex', () => ({ ...R.active(), manifestSha256: 'Z'.repeat(64) })],
    ['manifest wrong length', () => ({ ...R.active(), manifestSha256: 'a'.repeat(63) })],
    ['workerBinding namespace differs from record', () => ({ ...R.active(), workerBinding: workerBinding({ temporalNamespaceId: OTHER_UID }) })],
    ['array record', () => []],
    ['null record', () => null],
    ['prepare-pending replicas 0', () => ({ ...R.prepareKnown(), desiredReplicas: 0 })],
    ['first prepare-pending with binding', () => ({ ...R.prepareFirst(), binding: binding() })],
    ['first prepare-pending with manifest', () => ({ ...R.prepareFirst(), manifestSha256: MANIFEST })],
    ['known prepare-pending without binding', () => ({ ...R.prepareKnown(), binding: null })],
    ['known prepare-pending without workerBinding', () => ({ ...R.prepareKnown(), workerBinding: null })],
    ['create-pending replicas 0', () => ({ ...R.createPending(), desiredReplicas: 0 })],
    ['create-pending with UID', () => ({ ...R.createPending(), deploymentUid: DEP_UID })],
    ['create-pending without binding', () => ({ ...R.createPending(), binding: null })],
    ['create-pending without workerBinding', () => ({ ...R.createPending(), workerBinding: null })],
    ['create-pending with manifest', () => ({ ...R.createPending(), manifestSha256: MANIFEST })],
    ['parked replicas 1', () => ({ ...R.parked(), desiredReplicas: 1 })],
    ['parked without UID', () => ({ ...R.parked(), deploymentUid: null })],
    ['parked without binding', () => ({ ...R.parked(), binding: null })],
    ['parked without workerBinding', () => ({ ...R.parked(), workerBinding: null })],
    ['activation-pending replicas 0', () => ({ ...R.activation(), desiredReplicas: 0 })],
    ['activation-pending without UID', () => ({ ...R.activation(), deploymentUid: null })],
    ['activation-pending without manifest', () => ({ ...R.activation(), manifestSha256: null })],
    ['active without binding', () => ({ ...R.active(), binding: null })],
    ['active without workerBinding', () => ({ ...R.active(), workerBinding: null })],
    ['active without manifest', () => ({ ...R.active(), manifestSha256: null })],
    ['park-incomplete without UID and binding', () => ({ ...R.parkIncompleteUnresolved(), binding: null, workerBinding: null })],
    ['park-incomplete with binding lacks workerBinding', () => ({ ...R.parkIncompleteUnresolved(), workerBinding: null })],
    ['park-incomplete with UID lacks binding', () => ({ ...R.parkIncompleteKnown(), binding: null, workerBinding: null })],
  ];
  for (const [name, make] of cases) {
    assert.throws(() => validateApiFoundationRecord(make()), apiErr('api-foundation-invalid'), name);
  }
});

test('binding and node ids are strict and complete (table)', () => {
  assert.doesNotThrow(() => validateApiFoundationBinding(binding()));
  assert.doesNotThrow(() => validateApiFoundationBinding(binding(), { admittedNodes: [...NODES].reverse() }));
  const mut = (fn) => () => { const b = binding(); fn(b); return b; };
  /** @type {Array<[string, () => any]>} */
  const cases = [
    ['extra key', mut((b) => { b.extra = 1; })],
    ['missing nodes', mut((b) => { delete b.nodes; })],
    ['empty nodes', mut((b) => { b.nodes = {}; })],
    ['fingerprint uppercase', mut((b) => { b.fingerprint = FP.toUpperCase(); })],
    ['ref uses agent prefix', mut((b) => { b.ref = `offscreen-dev-workspace:agent-${FP}`; })],
    ['ref fingerprint differs', mut((b) => { b.ref = `offscreen-dev-workspace:api-foundation-${'0'.repeat(64)}`; })],
    ['ref with tag suffix', mut((b) => { b.ref += ':latest'; })],
    ['digest without sha256 prefix', mut((b) => { b.digest = 'b'.repeat(64); })],
    ['node name uppercase', mut((b) => { b.nodes.Bad = b.nodes[NODES[0]]; })],
    ['node name too long', mut((b) => { b.nodes['a'.repeat(254)] = b.nodes[NODES[0]]; })],
    ['node missing configId', mut((b) => { delete b.nodes[NODES[0]].configId; })],
    ['node extra key', mut((b) => { b.nodes[NODES[0]].x = CFG; })],
    ['node configId bad id', mut((b) => { b.nodes[NODES[0]].configId = 'sha256:short'; })],
    ['node manifestDigest null', mut((b) => { b.nodes[NODES[0]].manifestDigest = null; })],
    ['node targetDigest differs from receipt digest', mut((b) => { b.nodes[NODES[1]].targetDigest = CFG; })],
    ['node is not an object', mut((b) => { b.nodes[NODES[0]] = 'x'; })],
  ];
  for (const [name, make] of cases) {
    assert.throws(() => validateApiFoundationBinding(make()), apiErr('api-foundation-invalid'), name);
  }
  assert.throws(() => validateApiFoundationBinding(binding(), { admittedNodes: [NODES[0]] }), apiErr('api-foundation-invalid'), 'admitted subset');
  assert.throws(() => validateApiFoundationBinding(binding(), { admittedNodes: [...NODES, 'extra-node'] }), apiErr('api-foundation-invalid'), 'admitted superset');
  // Validated copies are frozen so a caller cannot mutate a verified binding.
  assert.ok(Object.isFrozen(validateApiFoundationBinding(binding())));
});

test('workerBinding is strict (table)', () => {
  assert.doesNotThrow(() => validateApiFoundationWorkerBinding(workerBinding()));
  const cases = [
    ['non-uuid deployment', workerBinding({ deploymentUid: 'x' })],
    ['api ref where agent ref required', workerBinding({ ref: `offscreen-dev-workspace:api-foundation-${FP}` })],
    ['bad digest', workerBinding({ digest: 'f'.repeat(64) })],
    ['bad bundle', workerBinding({ bundleSha256: 'nothex' })],
    ['non-uuid namespace', workerBinding({ temporalNamespaceId: 'x' })],
    ['extra key', { ...workerBinding(), nodes: {} }],
  ];
  for (const [name, wb] of cases) {
    assert.throws(() => validateApiFoundationWorkerBinding(wb), apiErr('api-foundation-invalid'), name);
  }
  const missing = workerBinding();
  delete missing.bundleSha256;
  assert.throws(() => validateApiFoundationWorkerBinding(missing), apiErr('api-foundation-invalid'));
});

test('journal checkpoint shape is strict in every phase (table)', () => {
  assert.doesNotThrow(() => validateApiFoundationJournal(J0));
  assert.doesNotThrow(() => validateApiFoundationJournal({ ...J0, device: '0' }));
  const j = (o) => ({ ...J0, ...o });
  const cases = [
    ['extra key', { ...J0, path: '/x' }],
    ['device numeric', j({ device: 64769 })],
    ['device leading zero', j({ device: '007' })],
    ['device negative', j({ device: '-1' })],
    ['device empty', j({ device: '' })],
    ['inode zero', j({ inode: '0' })],
    ['inode numeric', j({ inode: 1234 })],
    ['inode hex', j({ inode: '0x4d2' })],
    ['records 0', j({ records: 0 })],
    ['records float', j({ records: 1.5 })],
    ['records string', j({ records: '1' })],
    ['records above bound', j({ records: API_FOUNDATION_MAX_JOURNAL_RECORDS + 1 })],
    ['bytes 0', j({ bytes: 0 })],
    ['bytes above bound', j({ bytes: API_FOUNDATION_MAX_JOURNAL_BYTES + 1 })],
    ['bytes cannot hold records', j({ records: 10, bytes: 19 })],
    ['sha uppercase', j({ sha256: 'A'.repeat(64) })],
    ['sha prefixed', j({ sha256: `sha256:${'a'.repeat(64)}` })],
    ['sha short', j({ sha256: 'a'.repeat(63) })],
    ['null journal', null],
  ];
  for (const [name, journal] of cases) {
    assert.throws(() => validateApiFoundationJournal(journal), apiErr('api-foundation-invalid'), name);
  }
  // Bounds are inclusive.
  assert.doesNotThrow(() => validateApiFoundationJournal(j({ records: API_FOUNDATION_MAX_JOURNAL_RECORDS, bytes: API_FOUNDATION_MAX_JOURNAL_BYTES })));
  // And the same checkpoint failure surfaces for every phase representative.
  for (const [name, make] of Object.entries(R)) {
    assert.throws(() => validateApiFoundationRecord({ ...make(), journal: j({ inode: '0' }) }), apiErr('api-foundation-invalid'), name);
    const noJournal = make();
    delete noJournal.journal;
    assert.throws(() => validateApiFoundationRecord(noJournal), apiErr('api-foundation-invalid'), `${name} missing journal`);
  }
});

// ----------------------------------------------------------------------------
// Pure transitions
// ----------------------------------------------------------------------------

test('legal ordinary transitions (table)', () => {
  const m = (o) => (r) => ({ ...r, ...o });
  /** @type {Array<[string, any, any, object?]>} */
  const legal = [
    ['null > null', null, null],
    ['null > first prepare-pending (header-only)', null, R.prepareFirst()],
    ['prepare(first) > create-pending', R.prepareFirst(), R.createPending()],
    ['prepare(known) > activation-pending', R.prepareKnown(), R.activation()],
    ['prepare(known) > parked with no-unknown-mutation proof', R.prepareKnown(), R.parked(), { noUnknownMutation: true }],
    ['prepare(known) > park-incomplete', R.prepareKnown(), R.parkIncompleteKnown()],
    ['create-pending > activation-pending (ack UID)', R.createPending(), R.activation()],
    ['create-pending > parked (ack UID)', R.createPending(), R.parked()],
    ['create-pending > park-incomplete (UID unknown)', R.createPending(), R.parkIncompleteUnresolved()],
    ['activation-pending > active', R.activation(), R.active()],
    ['activation-pending > park-incomplete', R.activation(), R.parkIncompleteKnown()],
    ['active > park-incomplete', R.active(), R.parkIncompleteKnown()],
    ['park-incomplete(known) > parked', R.parkIncompleteKnown(), R.parked()],
    ['parked > prepare-pending', R.parked(), R.prepareKnown()],
    ['parked(no manifest) > prepare-pending', R.parkedNoManifest(), { ...R.prepareKnown(), manifestSha256: null }],
    ['identical active (idempotent)', R.active(), R.active()],
    ['identical unresolved create (idempotent)', R.createPending(), R.createPending()],
    ['identical unresolved park-incomplete (idempotent)', R.parkIncompleteUnresolved(), R.parkIncompleteUnresolved()],
    ['3 replicas retained across activation', m({ desiredReplicas: 3 })(R.prepareKnown()), m({ desiredReplicas: 3 })(R.activation())],
  ];
  for (const [name, from, to, options] of legal) {
    assert.doesNotThrow(() => assertApiFoundationTransition(from, to, options), name);
  }
});

test('illegal ordinary transitions (table)', () => {
  const same = (r) => clone(r);
  /** @type {Array<[string, any, any, string, object?]>} */
  const illegal = [
    ['undefined > null', undefined, null, 'api-foundation-transition'],
    ['null > undefined', null, undefined, 'api-foundation-transition'],
    ['null > create-pending', null, R.createPending(), 'api-foundation-transition'],
    ['null > known prepare-pending', null, R.prepareKnown(), 'api-foundation-transition'],
    ['null > active', null, R.active(), 'api-foundation-transition'],
    ['null > first prepare with advanced journal', null, withJournal(R.prepareFirst(), J1), 'api-foundation-transition'],
    ['prepare(first) > activation-pending (no UID)', R.prepareFirst(), R.activation(), 'api-foundation-transition'],
    ['prepare(first) > parked', R.prepareFirst(), R.parked(), 'api-foundation-transition', { noUnknownMutation: true }],
    ['prepare(first) > park-incomplete', R.prepareFirst(), R.parkIncompleteUnresolved(), 'api-foundation-transition'],
    ['prepare(known) > create-pending (known deployment never recreated)', R.prepareKnown(), R.createPending(), 'api-foundation-transition'],
    ['prepare(known) > parked without proof', R.prepareKnown(), R.parked(), 'api-foundation-transition'],
    ['prepare(known) > active', R.prepareKnown(), R.active(), 'api-foundation-transition'],
    ['prepare(first) > create-pending changing replicas', R.prepareFirst(), { ...R.createPending(), desiredReplicas: 3 }, 'api-foundation-transition'],
    ['prepare(known) > activation changing replicas', R.prepareKnown(), { ...R.activation(), desiredReplicas: 3 }, 'api-foundation-transition'],
    ['create-pending > prepare-pending', R.createPending(), R.prepareFirst(), 'api-foundation-transition'],
    ['create-pending > create-pending changed', R.createPending(), { ...R.createPending(), desiredReplicas: 3 }, 'api-foundation-pending'],
    ['create-pending > active (jumps activation)', R.createPending(), R.active(), 'api-foundation-transition'],
    ['create-pending > activation changing replicas', R.createPending(), { ...R.activation(), desiredReplicas: 3 }, 'api-foundation-transition'],
    ['unresolved park-incomplete > parked', R.parkIncompleteUnresolved(), R.parked(), 'api-foundation-pending'],
    ['unresolved park-incomplete > activation-pending', R.parkIncompleteUnresolved(), R.activation(), 'api-foundation-pending'],
    ['park-incomplete(known) > active', R.parkIncompleteKnown(), R.active(), 'api-foundation-transition'],
    ['park-incomplete(known) > activation-pending', R.parkIncompleteKnown(), R.activation(), 'api-foundation-transition'],
    ['park-incomplete(known) > prepare-pending', R.parkIncompleteKnown(), R.prepareKnown(), 'api-foundation-transition'],
    ['activation-pending > parked', R.activation(), R.parked(), 'api-foundation-transition'],
    ['activation-pending > prepare-pending', R.activation(), R.prepareKnown(), 'api-foundation-transition'],
    ['activation-pending > create-pending', R.activation(), R.createPending(), 'api-foundation-transition'],
    ['active > parked (must pass park-incomplete)', R.active(), R.parked(), 'api-foundation-transition'],
    ['active > activation-pending', R.active(), R.activation(), 'api-foundation-transition'],
    ['active > prepare-pending', R.active(), R.prepareKnown(), 'api-foundation-transition'],
    ['active > park-incomplete changing replicas', R.active(), { ...R.parkIncompleteKnown(), desiredReplicas: 3 }, 'api-foundation-transition'],
    ['active > park-incomplete changing manifest', R.active(), { ...R.parkIncompleteKnown(), manifestSha256: '7'.repeat(64) }, 'api-foundation-transition'],
    ['parked > active', R.parked(), R.active(), 'api-foundation-transition'],
    ['parked > activation-pending', R.parked(), R.activation(), 'api-foundation-transition'],
    ['parked > park-incomplete', R.parked(), R.parkIncompleteKnown(), 'api-foundation-transition'],
    ['parked > create-pending', R.parked(), R.createPending(), 'api-foundation-transition'],
    // Immutable identity.
    ['namespaceUid change', R.active(), { ...same(R.active()), namespaceUid: OTHER_UID }, 'api-foundation-transition'],
    ['createAttemptId change', R.active(), { ...same(R.active()), createAttemptId: '66666666-6666-4666-8666-666666666666' }, 'api-foundation-transition'],
    ['deploymentUid change once acknowledged', R.active(), { ...same(R.active()), deploymentUid: OTHER_UID }, 'api-foundation-transition'],
    ['binding change', R.active(), { ...same(R.active()), binding: { ...binding(), digest: `sha256:${'1'.repeat(64)}`, nodes: Object.fromEntries(NODES.map((n) => [n, { configId: CFG, manifestDigest: MAN, targetDigest: `sha256:${'1'.repeat(64)}` }])) } }, 'api-foundation-transition'],
    ['workerBinding change', R.active(), { ...same(R.active()), workerBinding: workerBinding({ deploymentUid: OTHER_UID }) }, 'api-foundation-transition'],
    ['manifest change once established', R.active(), { ...same(R.active()), manifestSha256: '7'.repeat(64) }, 'api-foundation-transition'],
    // Ordinary transitions never touch the journal.
    ['ordinary transition with journal advance', R.activation(), withJournal(R.active(), J1), 'api-foundation-transition'],
    ['ordinary same-phase journal rewrite', R.active(), withJournal(R.active(), J1), 'api-foundation-transition'],
    ['ordinary journal reset to header', withJournal(R.active(), J1), withJournal(R.active(), J0), 'api-foundation-transition'],
    ['ordinary transition changes inode', R.activation(), withJournal(R.active(), { ...J0, inode: '9999' }), 'api-foundation-transition'],
    ['ordinary transition changes device', R.activation(), withJournal(R.active(), { ...J0, device: '1' }), 'api-foundation-transition'],
    ['ordinary transition changes only sha', R.activation(), withJournal(R.active(), { ...J0, sha256: 'd'.repeat(64) }), 'api-foundation-transition'],
    // Clearing.
    ['clear active', R.active(), null, 'api-foundation-transition'],
    ['clear parked', R.parked(), null, 'api-foundation-transition', { noUnknownMutation: true, headerOnlyPreEffect: true }],
    ['clear known prepare-pending', R.prepareKnown(), null, 'api-foundation-transition', { noUnknownMutation: true, headerOnlyPreEffect: true }],
    ['clear create-pending (unresolved create)', R.createPending(), null, 'api-foundation-pending', { noUnknownMutation: true, headerOnlyPreEffect: true }],
    ['clear unresolved park-incomplete', R.parkIncompleteUnresolved(), null, 'api-foundation-pending', { noUnknownMutation: true, headerOnlyPreEffect: true }],
    ['clear first prepare-pending with no flags', R.prepareFirst(), null, 'api-foundation-transition'],
    ['clear first prepare-pending with only noUnknownMutation', R.prepareFirst(), null, 'api-foundation-transition', { noUnknownMutation: true }],
    ['clear first prepare-pending with only headerOnlyPreEffect', R.prepareFirst(), null, 'api-foundation-transition', { headerOnlyPreEffect: true }],
    ['clear first prepare-pending after journal advanced', withJournal(R.prepareFirst(), J1), null, 'api-foundation-transition', { noUnknownMutation: true, headerOnlyPreEffect: true }],
  ];
  for (const [name, from, to, id, options] of illegal) {
    assert.throws(() => assertApiFoundationTransition(from, to, options), apiErr(id), name);
  }
  // The one legal clear: proven pre-effect header-only first prepare-pending.
  assert.doesNotThrow(() => assertApiFoundationTransition(R.prepareFirst(), null, { noUnknownMutation: true, headerOnlyPreEffect: true }));
});

test('custody and exclusive-lane predicates distinguish absent from unknown', () => {
  assert.equal(apiFoundationHoldsExclusiveLane(null), false);
  assert.equal(apiFoundationHoldsExclusiveLane(undefined), false);
  for (const [name, make] of Object.entries(R)) {
    assert.equal(apiFoundationHoldsExclusiveLane(make()), true, name);
  }
  const unresolved = {
    prepareFirst: true, prepareKnown: true, createPending: true, parkIncompleteKnown: true,
    parkIncompleteUnresolved: true, parked: false, parkedNoManifest: false, activation: false, active: false,
  };
  for (const [name, expected] of Object.entries(unresolved)) {
    assert.equal(apiFoundationHoldsUnresolvedCustody(R[name]()), expected, name);
  }
  assert.equal(apiFoundationHoldsUnresolvedCustody(null), false);
});

test('UID and Worker mismatch refuse compatibility (table)', () => {
  const api = R.active();
  assert.doesNotThrow(() => assertApiFoundationWorkerCompatible(api, agentRecord()));
  assert.doesNotThrow(() => assertApiFoundationWorkerCompatible(null, null));
  assert.doesNotThrow(() => assertApiFoundationWorkerCompatible(null, agentRecord()));
  assert.doesNotThrow(() => assertApiFoundationWorkerCompatible(R.prepareFirst(), null), 'no workerBinding yet: Worker may be absent');
  assert.doesNotThrow(() => assertApiFoundationWorkerCompatible(R.prepareFirst(), agentRecord()), 'no workerBinding yet: any same-namespace Worker');
  const mutAgent = (fn) => { const a = agentRecord(); fn(a); return a; };
  /** @type {Array<[string, any, any]>} */
  const cases = [
    ['undefined api', undefined, null],
    ['undefined worker', api, undefined],
    ['Worker absent but binding retained', api, null],
    ['Worker deployment UID differs', api, agentRecord({ deploymentUid: OTHER_UID })],
    ['Worker binding absent', api, agentRecord({ binding: null, phase: 'parked', desiredReplicas: 0, deploymentUid: WORKER_UID })],
    ['Worker ref differs', api, mutAgent((a) => { const fp = '1'.repeat(64); a.binding.ref = `offscreen-dev-workspace:agent-${fp}`; a.binding.fingerprint = fp; })],
    ['Worker digest differs', api, mutAgent((a) => { a.binding.digest = `sha256:${'2'.repeat(64)}`; })],
    ['Worker bundle differs', api, mutAgent((a) => { a.binding.bundleSha256 = '3'.repeat(64); })],
    ['Worker namespaceUid differs', api, agentRecord({ namespaceUid: OTHER_UID })],
    ['Worker temporalNamespaceId differs', api, agentRecord({ temporalNamespaceId: OTHER_UID })],
    ['namespace differs even without workerBinding', R.prepareFirst(), agentRecord({ namespaceUid: OTHER_UID })],
  ];
  for (const [name, a, w] of cases) {
    assert.throws(() => assertApiFoundationWorkerCompatible(a, w), apiErr('api-foundation-worker-mismatch'), name);
  }
});

test('journal advance is exactly one record, same phase, same file, bytes grow (table)', () => {
  // Legal in every phase, including unresolved ones.
  for (const [name, make] of Object.entries(R)) {
    const from = make();
    const to = withJournal(from, J1);
    assert.doesNotThrow(() => assertApiFoundationTransition(from, to, { journalAdvance: true }), name);
    // The same change WITHOUT the explicit flag is an ordinary transition and refuses.
    assert.throws(() => assertApiFoundationTransition(from, to), apiErr('api-foundation-transition'), `${name} without flag`);
  }
  // Chained advances.
  assert.doesNotThrow(() => assertApiFoundationTransition(withJournal(R.active(), J1), withJournal(R.active(), J2), { journalAdvance: true }));

  const from = withJournal(R.active(), J1);
  /** @type {Array<[string, any]>} */
  const refused = [
    ['records +2', withJournal(R.active(), { ...J1, records: 4, bytes: 600 })],
    ['records unchanged', withJournal(R.active(), { ...J1, bytes: 400 })],
    ['records rewind', withJournal(R.active(), J0)],
    ['reset to a fresh header', withJournal(R.active(), { ...J0, bytes: 100 })],
    ['bytes equal', withJournal(R.active(), { ...J1, records: 3 })],
    ['bytes shrink', withJournal(R.active(), { ...J1, records: 3, bytes: 300 })],
    ['device changes', withJournal(R.active(), { ...J2, device: '1' })],
    ['inode changes (replacement file)', withJournal(R.active(), { ...J2, inode: '99999' })],
    ['identical (no advance)', from],
    ['phase changes', withJournal({ ...R.active(), phase: 'activation-pending' }, J2)],
    ['replicas change', withJournal({ ...R.active(), desiredReplicas: 3 }, J2)],
    ['attempt id changes', withJournal({ ...R.active(), createAttemptId: '66666666-6666-4666-8666-666666666666' }, J2)],
    ['UID changes', withJournal({ ...R.active(), deploymentUid: OTHER_UID }, J2)],
    ['manifest changes', withJournal({ ...R.active(), manifestSha256: '7'.repeat(64) }, J2)],
    ['binding changes', withJournal({ ...R.active(), binding: { ...binding(), nodes: { [NODES[0]]: binding().nodes[NODES[0]] } } }, J2)],
    ['clear record', null],
  ];
  for (const [name, to] of refused) {
    assert.throws(() => assertApiFoundationTransition(from, to, { journalAdvance: true }), apiErr('api-foundation-transition'), name);
  }
  // Advance past a record bound is an invalid checkpoint, not a legal advance.
  assert.throws(
    () => assertApiFoundationTransition(
      withJournal(R.active(), { ...J1, records: API_FOUNDATION_MAX_JOURNAL_RECORDS }),
      withJournal(R.active(), { ...J1, records: API_FOUNDATION_MAX_JOURNAL_RECORDS + 1, bytes: 9000 }),
      { journalAdvance: true },
    ),
    apiErr('api-foundation-invalid'),
  );
  assert.throws(
    () => assertApiFoundationTransition(
      withJournal(R.active(), { ...J1, bytes: API_FOUNDATION_MAX_JOURNAL_BYTES }),
      withJournal(R.active(), { ...J1, records: 3, bytes: API_FOUNDATION_MAX_JOURNAL_BYTES + 1 }),
      { journalAdvance: true },
    ),
    apiErr('api-foundation-invalid'),
  );
  // From absent, an advance is not a creation path.
  assert.throws(() => assertApiFoundationTransition(null, withJournal(R.prepareFirst(), J1), { journalAdvance: true }), apiErr('api-foundation-transition'));
});

// ----------------------------------------------------------------------------
// Registry compare-and-write (real temp registry)
// ----------------------------------------------------------------------------

function ownerRecord(n, extra = {}) {
  return {
    slotId: `dev-${n}`, worktreePath: `/canonical/checkout-${n}`, cluster: 'kind-offscreen-dev', namespace: `offscreen-dev-${n}`,
    ports: { game: 13100 + n * 4, control: 13101 + n * 4, tilt: 13102 + n * 4, spare: 13103 + n * 4 },
    processIdentity: null, resourceUids: { namespace: `uid-${n}` }, lease: null, ...extra,
  };
}

/**
 * dev-1: target slot (agent Worker active). dev-2: sibling with its own agent
 * Worker and its own API record. dev-3: sibling with no optional roles.
 */
function seedRegistry(root, { dev1 = {}, dev2 = {} } = {}) {
  writeRegistry(root, {
    version: 2,
    nextSequence: 4,
    environmentsById: {
      'dev-1': ownerRecord(1, { agentWorker: agentRecord(), ...dev1 }),
      'dev-2': ownerRecord(2, { agentWorker: agentRecord({ deploymentUid: OTHER_UID, createAttemptId: '66666666-6666-4666-8666-666666666666' }), apiFoundation: R.prepareFirst(), ...dev2 }),
      'dev-3': ownerRecord(3),
    },
    defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1', '/canonical/checkout-2': 'dev-2', '/canonical/checkout-3': 'dev-3' },
  });
}

function withRegistry(fn, seed = seedRegistry) {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-api-foundation-'));
  try {
    seed(root);
    return fn(root);
  } finally {
    try { chmodSync(root, 0o700); } catch { /* removed */ }
    rmSync(root, { recursive: true, force: true });
  }
}

const bytes = (root) => readFileSync(registryFilePath(root), 'utf8');
const env = (root, id) => readExistingRegistryV2(root).environmentsById[id];

function lockFor(root, slotId) {
  return acquireSlotOperationLock({ registryRoot: root, slotId, tryOnly: true });
}

/** Assert `fn` refuses with `id` and leaves registry bytes untouched. */
function assertRefusedUnchanged(root, id, fn, label) {
  const before = bytes(root);
  assert.throws(fn, regErr(id), label);
  assert.equal(bytes(root), before, `${label}: registry bytes changed`);
}

test('registry CAS drives the full lifecycle and preserves sibling roles and slots byte-for-byte', () => {
  withRegistry((root) => {
    const siblingsBefore = {
      agent1: JSON.stringify(env(root, 'dev-1').agentWorker),
      dev2: JSON.stringify(env(root, 'dev-2')),
      dev3: JSON.stringify(env(root, 'dev-3')),
    };
    const lock = lockFor(root, 'dev-1');
    try {
      const step = (expected, next, options = {}) => {
        const out = compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected, next, ...options });
        assert.deepEqual(out.apiFoundation, next);
        assert.deepEqual(readApiFoundationRecord(root, 'dev-1'), next);
        assert.equal(JSON.stringify(env(root, 'dev-1').agentWorker), siblingsBefore.agent1, 'agent worker preserved');
        assert.equal(JSON.stringify(env(root, 'dev-2')), siblingsBefore.dev2, 'sibling slot preserved');
        assert.equal(JSON.stringify(env(root, 'dev-3')), siblingsBefore.dev3, 'other slot preserved');
        return next;
      };
      assert.equal(readApiFoundationRecord(root, 'dev-1'), null, 'absent is null');
      assert.equal(Object.hasOwn(env(root, 'dev-1'), 'apiFoundation'), false, 'absent is not stored');
      let cur = step(null, R.prepareFirst());
      cur = step(cur, R.createPending());
      cur = step(cur, R.activation());
      cur = step(cur, R.active());
      cur = step(cur, withJournal(R.active(), J1), { journalAdvance: true });
      cur = step(cur, withJournal(R.active(), J2), { journalAdvance: true });
      cur = step(cur, withJournal(R.parkIncompleteKnown(), J2));
      cur = step(cur, withJournal(R.parked(), J2));
      cur = step(cur, withJournal(R.prepareKnown(), J2));
      cur = step(cur, withJournal(R.activation(), J2));
      // Park never clears the lane: the record (and its journal) remain.
      cur = step(cur, withJournal(R.parkIncompleteKnown(), J2));
      assert.equal(readApiFoundationRecord(root, 'dev-1').journal.records, 3);
    } finally { lock.release(); }
  });
});

test('registry CAS refuses illegal transitions with unchanged bytes (table)', () => {
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-1');
    try {
      const cas = (expected, next, options = {}) => () => compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected, next, ...options });
      compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst() });
      assertRefusedUnchanged(root, 'api-foundation-transition', cas(R.prepareFirst(), R.active()), 'prepare > active');
      assertRefusedUnchanged(root, 'api-foundation-transition', cas(R.prepareFirst(), null), 'clear without proof');
      assertRefusedUnchanged(root, 'api-foundation-transition', cas(R.prepareFirst(), withJournal(R.prepareFirst(), J1)), 'ordinary journal rewrite');
      assertRefusedUnchanged(root, 'api-foundation-transition', cas(R.prepareFirst(), withJournal(R.prepareFirst(), { ...J1, records: 5 }), { journalAdvance: true }), 'advance by 4');
      assertRefusedUnchanged(root, 'api-foundation-transition', cas(R.prepareFirst(), withJournal(R.prepareFirst(), { ...J1, inode: '777' }), { journalAdvance: true }), 'advance changing inode');
      assertRefusedUnchanged(root, 'api-foundation-invalid', cas(R.prepareFirst(), { ...R.prepareFirst(), extra: 1 }), 'invalid next');
      assertRefusedUnchanged(root, 'api-foundation-invalid', cas({ ...R.prepareFirst(), journal: undefined }, R.createPending()), 'invalid expected');
      assertRefusedUnchanged(root, 'api-foundation-invalid', cas(undefined, R.prepareFirst()), 'undefined expected is unknown');
      // Advance the durable record into an unresolved create and prove it cannot be cleared or replaced.
      compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: R.prepareFirst(), next: R.createPending() });
      assertRefusedUnchanged(root, 'api-foundation-pending', cas(R.createPending(), null, { noUnknownMutation: true, headerOnlyPreEffect: true }), 'clear unresolved create');
      assertRefusedUnchanged(root, 'api-foundation-transition', cas(R.createPending(), R.prepareFirst()), 'replace unresolved create with a prepare record');
      assertRefusedUnchanged(root, 'api-foundation-pending', cas(R.createPending(), { ...R.createPending(), desiredReplicas: 3 }), 'rewrite unresolved create');
    } finally { lock.release(); }
  });
});

test('stale expected predecessor and lost CAS race refuse with unchanged bytes', () => {
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-1');
    try {
      compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst() });
      // Stale: caller believes the slot is absent.
      assertRefusedUnchanged(root, 'api-foundation-stale', () => compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst() }), 'absent expected vs present');
      // Stale: caller holds an older journal checkpoint. Advance through J1, then try J0 -> J1 again.
      compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: R.prepareFirst(), next: withJournal(R.prepareFirst(), J1), journalAdvance: true });
      assertRefusedUnchanged(root, 'api-foundation-stale', () => compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: R.prepareFirst(), next: withJournal(R.prepareFirst(), J1), journalAdvance: true }), 'stale checkpoint replay');
      // A raced external writer changing a non-journal field also stales the CAS.
      assertRefusedUnchanged(root, 'api-foundation-stale', () => compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: { ...withJournal(R.prepareFirst(), J1), desiredReplicas: 3 }, next: { ...withJournal(R.createPending(), J1), desiredReplicas: 3 } }), 'different expected predecessor');
      // Expected null vs present record on a slot that never had one is the symmetric case.
      assertRefusedUnchanged(root, 'api-foundation-stale', () => compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-3', slotLock: (() => { const l = lockFor(root, 'dev-3'); return l; })(), expected: R.prepareFirst(), next: R.createPending() }), 'present expected vs absent');
    } finally { lock.release(); }
  });
});

test('lost, released, foreign or malformed slot lock refuses before any registry access', () => {
  withRegistry((root) => {
    const sibling = lockFor(root, 'dev-3');
    let own = null;
    const released = lockFor(root, 'dev-2');
    released.release();
    try {
      const args = { registryRoot: root, slotId: 'dev-1', expected: null, next: R.prepareFirst() };
      const lockCases = [
        ['released lock', released],
        ['lock of another slot', sibling],
        ['missing lock', undefined],
        ['null lock', null],
        ['lock without isHeld', { slotId: 'dev-1', registryRoot: root }],
        ['lock on another registry root', { slotId: 'dev-1', registryRoot: '/elsewhere', isHeld: () => true }],
        ['lock reporting not held', { slotId: 'dev-1', registryRoot: root, isHeld: () => false }],
      ];
      for (const [name, slotLock] of lockCases) {
        assertRefusedUnchanged(root, 'api-foundation-slot-lock', () => compareAndWriteApiFoundation({ ...args, slotLock }), name);
      }
      // The lock is lost mid-operation (released by another path) -> next CAS refuses.
      const mid = lockFor(root, 'dev-1');
      mid.release();
      assertRefusedUnchanged(root, 'api-foundation-slot-lock', () => compareAndWriteApiFoundation({ ...args, slotLock: mid }), 'lock lost after acquisition');
      // Paired CAS uses lockHandle with the same refusal.
      assertRefusedUnchanged(root, 'api-foundation-slot-lock', () => compareAndWriteOptionalRoles({
        registryRoot: root, slotId: 'dev-1', lockHandle: mid, expectedAgent: agentRecord(), expectedApi: null, nextAgent: agentRecord(), nextApi: R.prepareFirst(),
      }), 'paired lost lock');
      // A held slot lock is exclusive: a second tryOnly acquisition is busy.
      own = lockFor(root, 'dev-1');
      assert.throws(() => lockFor(root, 'dev-1'), regErr('slot-operation-busy'));
    } finally { own?.release(); sibling.release(); }
  });
});

test('v1, unattached, unknown and unreadable targets refuse and change nothing', () => {
  // v1 registry
  const v1Root = mkdtempSync(join(tmpdir(), 'offscreen-api-foundation-v1-'));
  try {
    writeRegistry(v1Root, { version: 1, nextSequence: 2, ownersByWorktree: { '/canonical/checkout-1': ownerRecord(1) } });
    const before = bytes(v1Root);
    assert.throws(() => readApiFoundationRecord(v1Root, 'dev-1'), regErr('registry-version'));
    const lock = lockFor(v1Root, 'dev-1');
    try {
      assert.throws(() => compareAndWriteApiFoundation({ registryRoot: v1Root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst() }), (e) => e?.refusal === true);
    } finally { lock.release(); }
    assert.equal(bytes(v1Root), before, 'v1 registry bytes unchanged');
    // v1 record carrying apiFoundation is invalid, never silently migrated.
    writeRegistry(v1Root, { version: 1, nextSequence: 2, ownersByWorktree: { '/canonical/checkout-1': { ...ownerRecord(1), apiFoundation: R.active() } } });
    assert.throws(() => readApiFoundationRecord(v1Root, 'dev-1'), (e) => e?.refusal === true);
  } finally { rmSync(v1Root, { recursive: true, force: true }); }

  withRegistry((root) => {
    const reserved = reserveUnattachedEnvironment(root, { isPortAvailable: () => true });
    assert.equal(reserved.worktreePath, null);
    const slotId = reserved.slotId;
    assert.throws(() => readApiFoundationRecord(root, slotId), regErr('api-foundation-unattached'));
    const lock = lockFor(root, slotId);
    try {
      assertRefusedUnchanged(root, 'api-foundation-unattached', () => compareAndWriteApiFoundation({ registryRoot: root, slotId, slotLock: lock, expected: null, next: R.prepareFirst() }), 'unattached CAS');
      assertRefusedUnchanged(root, 'api-foundation-unattached', () => compareAndWriteOptionalRoles({
        registryRoot: root, slotId, lockHandle: lock, expectedAgent: null, expectedApi: null, nextAgent: null, nextApi: R.prepareFirst(),
      }), 'unattached paired CAS');
    } finally { lock.release(); }
    // Unattached reservation carrying an apiFoundation field is a corrupt registry.
    const snap = readExistingRegistryV2(root);
    snap.environmentsById[slotId].apiFoundation = R.prepareFirst();
    writeRegistry(root, snap);
    assert.throws(() => readExistingRegistryV2(root), regErr('api-foundation-unattached'));
    // Unknown slot.
    assert.throws(() => readApiFoundationRecord(root, 'dev-99'), (e) => e?.refusal === true);
  });
});

test('null (absent) is distinct from a present-but-invalid or undefined record in the registry', () => {
  withRegistry((root) => {
    // Explicit null apiFoundation field in stored bytes is not "absent": it is invalid.
    const snap = readExistingRegistryV2(root);
    snap.environmentsById['dev-1'].apiFoundation = null;
    writeFileSync(registryFilePath(root), `${JSON.stringify(snap)}\n`);
    assert.throws(() => readExistingRegistryV2(root), regErr('api-foundation-invalid'));
    // A stored record that fails strict validation (no journal) refuses the whole read.
    const bad = R.active();
    delete bad.journal;
    snap.environmentsById['dev-1'].apiFoundation = bad;
    writeFileSync(registryFilePath(root), `${JSON.stringify(snap)}\n`);
    assert.throws(() => readExistingRegistryV2(root), regErr('api-foundation-invalid'));
    // The stored record cannot carry the API UID inside resourceUids either.
    snap.environmentsById['dev-1'].apiFoundation = R.active();
    snap.environmentsById['dev-1'].resourceUids = { namespace: DEP_UID };
    writeFileSync(registryFilePath(root), `${JSON.stringify(snap)}\n`);
    assert.throws(() => readExistingRegistryV2(root), regErr('api-foundation-invalid'));
    snap.environmentsById['dev-1'].resourceUids = { 'api-foundation': 'x' };
    writeFileSync(registryFilePath(root), `${JSON.stringify(snap)}\n`);
    assert.throws(() => readExistingRegistryV2(root), regErr('api-foundation-invalid'));
  });
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-1');
    try {
      const before = bytes(root);
      for (const key of ['expected', 'next']) {
        const args = { registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst(), [key]: undefined };
        assert.throws(() => compareAndWriteApiFoundation(args), (e) => e?.refusal === true || e instanceof ApiFoundationError || e instanceof TypeError, `undefined ${key}`);
        assert.equal(bytes(root), before);
      }
      for (const key of ['expectedAgent', 'expectedApi', 'nextAgent', 'nextApi']) {
        const args = { registryRoot: root, slotId: 'dev-1', lockHandle: lock, expectedAgent: agentRecord(), expectedApi: null, nextAgent: agentRecord(), nextApi: R.prepareFirst(), [key]: undefined };
        assertRefusedUnchanged(root, 'api-foundation-invalid', () => compareAndWriteOptionalRoles(args), `paired undefined ${key}`);
      }
    } finally { lock.release(); }
  });
});

test('Worker compatibility is enforced inside the CAS with unchanged bytes', () => {
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-1');
    try {
      compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst() });
      // dev-1 Worker is WORKER_UID; a record binding another Worker UID refuses.
      const mismatched = { ...R.createPending(), workerBinding: workerBinding({ deploymentUid: OTHER_UID }) };
      assertRefusedUnchanged(root, 'api-foundation-worker-mismatch', () => compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: R.prepareFirst(), next: mismatched }), 'UID mismatch');
      const wrongDigest = { ...R.createPending(), workerBinding: workerBinding({ digest: `sha256:${'2'.repeat(64)}` }) };
      assertRefusedUnchanged(root, 'api-foundation-worker-mismatch', () => compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: R.prepareFirst(), next: wrongDigest }), 'artifact mismatch');
      // The matching one passes.
      compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: R.prepareFirst(), next: R.createPending() });
    } finally { lock.release(); }
  });
  // Worker absent on the slot but the record binds a Worker.
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-3');
    try {
      compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-3', slotLock: lock, expected: null, next: R.prepareFirst() });
      assertRefusedUnchanged(root, 'api-foundation-worker-mismatch', () => compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-3', slotLock: lock, expected: R.prepareFirst(), next: R.createPending() }), 'Worker absent');
    } finally { lock.release(); }
  });
  // A Worker CAS that would break the retained API workerBinding is not prevented by
  // the Worker owner, so the registry read-back refuses a registry whose pair mismatches.
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-1');
    try {
      compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst() });
      compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: R.prepareFirst(), next: R.createPending() });
      const workerAfter = agentRecord({ phase: 'park-incomplete' });
      // Same Worker identity (park-incomplete) is still compatible.
      compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: agentRecord(), next: workerAfter });
      assert.equal(env(root, 'dev-1').agentWorker.phase, 'park-incomplete');
      assert.equal(env(root, 'dev-1').apiFoundation.phase, 'create-pending', 'API role preserved by the Worker CAS');
    } finally { lock.release(); }
  });
});

test('paired CAS: first reservation, rollback of proven header-only pre-effect, sibling preservation', () => {
  withRegistry((root) => {
    const siblings = JSON.stringify([env(root, 'dev-2'), env(root, 'dev-3')]);
    const lock = lockFor(root, 'dev-3');
    try {
      const out = compareAndWriteOptionalRoles({
        registryRoot: root, slotId: 'dev-3', lockHandle: lock,
        expectedAgent: null, expectedApi: null,
        nextAgent: agentRecord({ deploymentUid: null, phase: 'prepare-pending', binding: null, manifestSha256: null }),
        nextApi: R.prepareFirst(),
      });
      assert.equal(out.apiFoundation.phase, 'prepare-pending');
      assert.equal(out.agentWorker.phase, 'prepare-pending');
      assert.equal(JSON.stringify([env(root, 'dev-2')]), JSON.stringify([JSON.parse(siblings)[0]]), 'sibling preserved');
      // Rollback of the proven pre-effect header-only record restores absence of both roles.
      compareAndWriteOptionalRoles({
        registryRoot: root, slotId: 'dev-3', lockHandle: lock,
        expectedAgent: out.agentWorker, expectedApi: out.apiFoundation,
        nextAgent: null, nextApi: null, noUnknownMutation: true,
      });
      assert.equal(Object.hasOwn(env(root, 'dev-3'), 'apiFoundation'), false);
      assert.equal(Object.hasOwn(env(root, 'dev-3'), 'agentWorker'), false);
      assert.equal(JSON.stringify([env(root, 'dev-2')]), JSON.stringify([JSON.parse(siblings)[0]]));
    } finally { lock.release(); }
  });
});

test('paired CAS refuses (table) with UNCHANGED registry bytes', () => {
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-3');
    try {
      const pendingAgent = agentRecord({ deploymentUid: null, phase: 'prepare-pending', binding: null, manifestSha256: null });
      const ok = { registryRoot: root, slotId: 'dev-3', lockHandle: lock, expectedAgent: null, expectedApi: null, nextAgent: pendingAgent, nextApi: R.prepareFirst() };
      // Combined admission predicate refuses: neither role is written.
      const verdicts = [
        ['admit not ok', () => ({ ok: false, detail: 'headroom' })],
        ['admit throws', () => { throw new Error('boom'); }],
        ['admit returns thenable', () => Promise.resolve({ ok: true })],
        ['admit returns nothing', () => undefined],
        ['admit returns ok:"true"', () => ({ ok: 'true' })],
      ];
      for (const [name, admit] of verdicts) {
        assertRefusedUnchanged(root, 'api-foundation-capacity', () => compareAndWriteOptionalRoles({ ...ok, admit }), name);
        assert.equal(Object.hasOwn(env(root, 'dev-3'), 'agentWorker'), false, `${name}: agent role not half-written`);
        assert.equal(Object.hasOwn(env(root, 'dev-3'), 'apiFoundation'), false, `${name}: api role not half-written`);
      }
      // Admit sees a private snapshot copy; mutating it never reaches the registry.
      compareAndWriteOptionalRoles({ ...ok, admit: (snap) => { delete snap.environmentsById['dev-2']; snap.environmentsById['dev-3'].namespace = 'x'; return { ok: true }; } });
      assert.ok(env(root, 'dev-2'));
      assert.equal(env(root, 'dev-3').namespace, 'offscreen-dev-3');
      compareAndWriteOptionalRoles({
        registryRoot: root, slotId: 'dev-3', lockHandle: lock,
        expectedAgent: pendingAgent, expectedApi: R.prepareFirst(), nextAgent: null, nextApi: null, noUnknownMutation: true,
      });
      // Predicate failures of each half.
      assertRefusedUnchanged(root, 'api-foundation-stale', () => compareAndWriteOptionalRoles({ ...ok, expectedAgent: pendingAgent }), 'stale agent expectation');
      assertRefusedUnchanged(root, 'api-foundation-stale', () => compareAndWriteOptionalRoles({ ...ok, expectedApi: R.prepareFirst() }), 'stale api expectation');
      // Seed a paired state to refuse transitions against.
      compareAndWriteOptionalRoles(ok);
      const refusals = [
        ['clear both without noUnknownMutation', { expectedAgent: pendingAgent, expectedApi: R.prepareFirst(), nextAgent: null, nextApi: null }, 'agent-worker-transition'],
        ['clear with a mismatched (advanced-journal) API expectation', { expectedAgent: pendingAgent, expectedApi: withJournal(R.prepareFirst(), J1), nextAgent: null, nextApi: null, noUnknownMutation: true }, 'api-foundation-transition'],
        ['paired journal advance is not allowed', { expectedAgent: pendingAgent, expectedApi: R.prepareFirst(), nextAgent: pendingAgent, nextApi: withJournal(R.prepareFirst(), J1) }, 'api-foundation-transition'],
        ['API workerBinding not matching next agent', { expectedAgent: pendingAgent, expectedApi: R.prepareFirst(), nextAgent: pendingAgent, nextApi: { ...R.createPending(), workerBinding: workerBinding({ deploymentUid: OTHER_UID }) } }, 'api-foundation-worker-mismatch'],
        ['API record invalid', { expectedAgent: pendingAgent, expectedApi: R.prepareFirst(), nextAgent: pendingAgent, nextApi: { ...R.createPending(), extra: 1 } }, 'api-foundation-invalid'],
        ['agent record invalid', { expectedAgent: pendingAgent, expectedApi: R.prepareFirst(), nextAgent: { ...pendingAgent, extra: 1 }, nextApi: R.prepareFirst() }, 'agent-worker-invalid'],
        ['illegal Worker transition', { expectedAgent: pendingAgent, expectedApi: R.prepareFirst(), nextAgent: { ...pendingAgent, createAttemptId: '66666666-6666-4666-8666-666666666666' }, nextApi: R.prepareFirst() }, 'agent-worker-transition'],
      ];
      for (const [name, args, id] of refusals) {
        assertRefusedUnchanged(root, id, () => compareAndWriteOptionalRoles({ registryRoot: root, slotId: 'dev-3', lockHandle: lock, ...args }), name);
      }
      // Rollback is refused once the journal has advanced, even with the flag.
      const advanced = withJournal(R.prepareFirst(), J1);
      compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-3', slotLock: lock, expected: R.prepareFirst(), next: advanced, journalAdvance: true });
      assertRefusedUnchanged(root, 'api-foundation-transition', () => compareAndWriteOptionalRoles({
        registryRoot: root, slotId: 'dev-3', lockHandle: lock, expectedAgent: pendingAgent, expectedApi: advanced, nextAgent: null, nextApi: null, noUnknownMutation: true,
      }), 'rollback after journal advance');
    } finally { lock.release(); }
  });
});

test('single-role CAS admit predicate: capacity refusal leaves bytes unchanged', () => {
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-1');
    try {
      const base = { registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst() };
      for (const admit of [() => ({ ok: false }), () => { throw new Error('x'); }, () => Promise.resolve({ ok: true })]) {
        assertRefusedUnchanged(root, 'api-foundation-capacity', () => compareAndWriteApiFoundation({ ...base, admit }), 'admit refusal');
      }
      compareAndWriteApiFoundation({ ...base, admit: () => ({ ok: true }) });
      assert.equal(env(root, 'dev-1').apiFoundation.phase, 'prepare-pending');
    } finally { lock.release(); }
  });
});

test('journal checkpoint through the registry: watermark survives phase transitions; exact +1 only with the flag; no reset or rewind', () => {
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-1');
    try {
      const cas = (expected, next, options = {}) => compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected, next, ...options });
      cas(null, R.prepareFirst());
      cas(R.prepareFirst(), withJournal(R.prepareFirst(), J1), { journalAdvance: true });
      // Phase transition preserves the advanced watermark byte-for-byte; resetting is refused.
      assertRefusedUnchanged(root, 'api-foundation-transition', () => cas(withJournal(R.prepareFirst(), J1), R.createPending()), 'transition with reset journal');
      cas(withJournal(R.prepareFirst(), J1), withJournal(R.createPending(), J1));
      assert.deepEqual(readApiFoundationRecord(root, 'dev-1').journal, J1);
      cas(withJournal(R.createPending(), J1), withJournal(R.activation(), J1));
      cas(withJournal(R.activation(), J1), withJournal(R.active(), J1));
      // Advance only exact +1, same file.
      assertRefusedUnchanged(root, 'api-foundation-transition', () => cas(withJournal(R.active(), J1), withJournal(R.active(), { ...J1, records: 4, bytes: 900 }), { journalAdvance: true }), '+2');
      assertRefusedUnchanged(root, 'api-foundation-transition', () => cas(withJournal(R.active(), J1), withJournal(R.active(), J0), { journalAdvance: true }), 'rewind to header');
      assertRefusedUnchanged(root, 'api-foundation-transition', () => cas(withJournal(R.active(), J1), withJournal(R.active(), { ...J2, inode: '42' }), { journalAdvance: true }), 'replacement inode');
      assertRefusedUnchanged(root, 'api-foundation-transition', () => cas(withJournal(R.active(), J1), withJournal(R.active(), J2)), 'advance without explicit flag');
      assertRefusedUnchanged(root, 'api-foundation-transition', () => cas(withJournal(R.active(), J1), withJournal({ ...R.active(), desiredReplicas: 3 }, J2), { journalAdvance: true }), 'advance with other field change');
      cas(withJournal(R.active(), J1), withJournal(R.active(), J2), { journalAdvance: true });
      // Park never clears the lane or the checkpoint.
      cas(withJournal(R.active(), J2), withJournal(R.parkIncompleteKnown(), J2));
      assertRefusedUnchanged(root, 'api-foundation-transition', () => cas(withJournal(R.parkIncompleteKnown(), J2), null, { noUnknownMutation: true, headerOnlyPreEffect: true }), 'park cannot clear');
      cas(withJournal(R.parkIncompleteKnown(), J2), withJournal(R.parked(), J2));
      assert.deepEqual(readApiFoundationRecord(root, 'dev-1').journal, J2);
      assert.equal(readApiFoundationRecord(root, 'dev-1').phase, 'parked');
    } finally { lock.release(); }
  });
});

// ----------------------------------------------------------------------------
// Durable publication failures (real filesystem faults, no src seam)
// ----------------------------------------------------------------------------

// writeRegistry imports node:fs bindings directly and exposes no fs seam, so the
// admit predicate (which runs synchronously inside the registry lock, after the
// read and before writeRegistry) is used to arm a REAL filesystem fault that the
// later publication step hits.

test('publication failure creating/writing the temp file never returns success and preserves the sibling role', () => {
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-1');
    try {
      const before = bytes(root);
      const siblingAgent = JSON.stringify(env(root, 'dev-1').agentWorker);
      const siblingSlot = JSON.stringify(env(root, 'dev-2'));
      const tmp = `${registryFilePath(root)}.tmp-${process.pid}`;
      let returned = false;
      assert.throws(() => {
        compareAndWriteApiFoundation({
          registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst(),
          admit: () => { mkdirSync(tmp); return { ok: true }; }, // temp path is a directory: open(w) fails EISDIR
        });
        returned = true;
      }, (e) => e?.code === 'EISDIR');
      assert.equal(returned, false);
      rmSync(tmp, { recursive: true, force: true });
      assert.equal(bytes(root), before, 'registry bytes unchanged');
      assert.equal(JSON.stringify(env(root, 'dev-1').agentWorker), siblingAgent);
      assert.equal(JSON.stringify(env(root, 'dev-2')), siblingSlot);
      assert.equal(readApiFoundationRecord(root, 'dev-1'), null);
      assert.deepEqual(readdirSync(root).filter((f) => f.includes('.tmp-')), []);
    } finally { lock.release(); }
  });
});

test('publication failure at rename never returns success, leaves no temp file, and the sibling role survives', () => {
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-1');
    try {
      const file = registryFilePath(root);
      const before = bytes(root);
      const siblingAgent = JSON.stringify(env(root, 'dev-1').agentWorker);
      const siblingSlot = JSON.stringify(env(root, 'dev-2'));
      let returned = false;
      assert.throws(() => {
        compareAndWriteApiFoundation({
          registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst(),
          // Arm: the registry path becomes a directory, so rename(tmp, file) fails.
          admit: () => { rmSync(file); mkdirSync(file); return { ok: true }; },
        });
        returned = true;
      }, (e) => ['EISDIR', 'ENOTDIR', 'ENOTEMPTY', 'EEXIST', 'EPERM'].includes(e?.code));
      assert.equal(returned, false);
      assert.deepEqual(readdirSync(root).filter((f) => f.includes('.tmp-')), [], 'temp file cleaned up on rename failure');
      rmSync(file, { recursive: true });
      writeFileSync(file, before);
      assert.equal(JSON.stringify(env(root, 'dev-1').agentWorker), siblingAgent);
      assert.equal(JSON.stringify(env(root, 'dev-2')), siblingSlot);
      assert.equal(readApiFoundationRecord(root, 'dev-1'), null, 'no half-published API record');
    } finally { lock.release(); }
  });
});

test('publication failure at directory fsync never returns success; the sibling role survives', { skip: process.getuid?.() === 0 ? 'root bypasses directory permission bits' : false }, () => {
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-1');
    try {
      const siblingAgent = JSON.stringify(env(root, 'dev-1').agentWorker);
      const siblingSlot = JSON.stringify(env(root, 'dev-2'));
      let returned = false;
      try {
        assert.throws(() => {
          compareAndWriteApiFoundation({
            registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst(),
            // Arm: drop directory read permission so open(dir, 'r') for the final fsync fails,
            // while the temp create and rename (need only w+x) still succeed.
            admit: () => { chmodSync(root, 0o300); return { ok: true }; },
          });
          returned = true;
        }, (e) => e?.code === 'EACCES');
      } finally {
        chmodSync(root, 0o700);
      }
      assert.equal(returned, false, 'a failed directory fsync must not return success');
      // The rename already happened (unknown durability): the reread is allowed to show either state,
      // but the sibling role and slots are never damaged and no temp file remains.
      assert.equal(JSON.stringify(env(root, 'dev-1').agentWorker), siblingAgent);
      assert.equal(JSON.stringify(env(root, 'dev-2')), siblingSlot);
      assert.deepEqual(readdirSync(root).filter((f) => f.includes('.tmp-')), []);
      const after = readApiFoundationRecord(root, 'dev-1');
      assert.ok(after === null || after.phase === 'prepare-pending');
    } finally { lock.release(); }
  });
});

test('publication failure at paired CAS rename preserves both prior roles', () => {
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-3');
    try {
      const file = registryFilePath(root);
      const before = bytes(root);
      let returned = false;
      assert.throws(() => {
        compareAndWriteOptionalRoles({
          registryRoot: root, slotId: 'dev-3', lockHandle: lock, expectedAgent: null, expectedApi: null,
          nextAgent: agentRecord({ deploymentUid: null, phase: 'prepare-pending', binding: null, manifestSha256: null }),
          nextApi: R.prepareFirst(),
          admit: () => { rmSync(file); mkdirSync(file); return { ok: true }; },
        });
        returned = true;
      }, (e) => typeof e?.code === 'string');
      assert.equal(returned, false);
      rmSync(file, { recursive: true });
      writeFileSync(file, before);
      assert.equal(Object.hasOwn(env(root, 'dev-3'), 'agentWorker'), false);
      assert.equal(Object.hasOwn(env(root, 'dev-3'), 'apiFoundation'), false);
      assert.equal(JSON.stringify(env(root, 'dev-1').agentWorker), JSON.stringify(agentRecord()));
      assert.ok(env(root, 'dev-2').apiFoundation);
    } finally { lock.release(); }
  });
});

test.todo('publication failure at temp-file fsync: not injectable without a src seam (writeRegistry binds node:fs fsyncSync directly; a real fsync error on a regular temp file cannot be provoked; needs a seam or --experimental-test-module-mocks; path is source-inspected only: fsync inside try, close in finally, temp unlinked when not renamed)');

test('registry write is durable-shaped: no stray temp file after success and readback equals written bytes', () => {
  withRegistry((root) => {
    const lock = lockFor(root, 'dev-1');
    try {
      compareAndWriteApiFoundation({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: R.prepareFirst() });
      assert.deepEqual(readdirSync(root).filter((f) => f.includes('.tmp-')), []);
      assert.ok(existsSync(registryFilePath(root)));
      assert.equal(JSON.stringify(JSON.parse(bytes(root)).environmentsById['dev-1'].apiFoundation), JSON.stringify(R.prepareFirst()));
    } finally { lock.release(); }
  });
});
