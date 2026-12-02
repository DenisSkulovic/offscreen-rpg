import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NarrativeFault } from '../src/narrative-v1/contracts.js';
import type { RefusalCode } from '../src/narrative-v1/contracts.js';
import { bindObservations, resolveEvidence } from '../src/narrative-v1/observations.js';
import { prepareValidated } from '../src/narrative-v1/prepare.js';
import type { PreparedContext } from '../src/narrative-v1/prepare.js';
import { parseWriterCandidate, validateDeliveryBinding } from '../src/narrative-v1/terminal.js';
import {
  K,
  STAGE,
  WORLD_TEXT,
  accessorArray,
  bytes,
  capCreate,
  capRead,
  continuationInput,
  counter,
  grants,
  h,
  openingInput,
  projection,
  scalars,
  scope,
  sha,
  stressInput,
  toJsonValue,
  trapProxy,
  uuid,
  view,
  withFields,
} from './narrative-v1-fixtures.js';
import type { Counter, Input, Row } from './narrative-v1-fixtures.js';

// ---------------------------------------------------------------------------------------------
// Local builders (independent of src; fixtures file is shared and not edited)
// ---------------------------------------------------------------------------------------------

function fault(fn: () => unknown, code: RefusalCode): void {
  assert.throws(
    fn,
    (error: unknown) => {
      assert.ok(error instanceof NarrativeFault, `expected NarrativeFault, got ${String(error)}`);
      assert.equal(error.code, code);
      return true;
    },
  );
}

function context(input: Input = openingInput()): PreparedContext {
  return prepareValidated(input);
}

const DELIVERY_A = uuid(41);
// Valid v4 shape except an uppercase hex digit (the fixture IDs are digit-only, so toUpperCase() alone would not change them).
const UPPER_ID = 'A0000000-0000-4000-8000-000000000041';
const DELIVERY_B = uuid(42);

function commitmentOf(c: PreparedContext): { canonical: string; digest: string } {
  return { canonical: c.prepared.commitment.canonical, digest: c.prepared.commitment.digest };
}

function goodCandidate(): Record<string, unknown> {
  return {
    scene: {
      title: 'The market',
      paragraphs: ['You reach the quay-side stalls before sunset.'],
      prompt: 'What do you do?',
      choices: [{ localKey: 'browse', label: 'Browse the stalls', intent: 'Look over what is for sale.' }],
    },
    evidence: [],
    selectedCandidates: [],
  };
}

function candidateWith(scene: Record<string, unknown> = {}, top: Record<string, unknown> = {}): Record<string, unknown> {
  const base = goodCandidate();
  return { ...base, ...top, scene: { ...(base['scene'] as object), ...scene } };
}

function choice(key: string, label: string, intent: string, description?: string): Record<string, unknown> {
  const c: Record<string, unknown> = { localKey: key, label, intent };
  if (description !== undefined) c['description'] = description;
  return c;
}

function stage(): Record<string, unknown> {
  return { stageId: STAGE, fence: 0, state: 'open', pending: false, activeArtifacts: [] };
}

function delivery(c: PreparedContext, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: 'completed',
    prepareDigest: c.prepared.commitment.digest,
    deliveryId: DELIVERY_A,
    candidate: goodCandidate(),
    ...fields,
  };
}

function observations(c: PreparedContext, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    prepareDigest: c.prepared.commitment.digest,
    deliveryId: DELIVERY_A,
    scope: scope(),
    view: view(),
    grants: grants(),
    stageId: STAGE,
    stage: stage(),
    laterSources: [],
    artifactAliases: [],
    ...fields,
  };
}

function readRef(): Row {
  return (capRead() as unknown[]).slice(0, 5);
}
function lateRow(alias: string, p: Row, descriptor: Row = readRef()): Row {
  return [alias, p, descriptor];
}

/** Late projection n with text; ids uuid(n), member uuid(n+100). */
function late(n: number, text: string, options: Parameters<typeof projection>[2] = {}): Row {
  return projection(n, text, { required: false, ...options });
}

/** Independent expected E tuple for a projection built by `projection(n, text, ...)`. */
function expectE(n: number, text: string, relation: string, projectionId = 'markdown.v1'): unknown[] {
  return [[view(), uuid(7), uuid(n + 100)], relation, projectionId, 0, scalars(text), uuid(n), sha(text)];
}

function evidenceCandidate(entries: [string, string][]): Record<string, unknown> {
  return {
    ...goodCandidate(),
    evidence: entries.map(([alias, relation]) => ({ alias, relation })),
  };
}

/** The three terminal phases in the order the interpreter runs them; first fault wins. */
function run(
  c: PreparedContext,
  d: unknown,
  o: unknown,
  commitment: unknown = commitmentOf(c),
) {
  const bound = validateDeliveryBinding(c.prepared, commitment, d, o);
  const candidate = parseWriterCandidate(bound.candidate);
  return bindObservations(c, bound, candidate);
}

function getterObject(c: Counter, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const o: Record<string, unknown> = { ...extra };
  Object.defineProperty(o, 'trap', {
    enumerable: true,
    configurable: true,
    get() {
      c.count += 1;
      return 1;
    },
  });
  return o;
}

function topLevelGetter(base: Record<string, unknown>, key: string, c: Counter): Record<string, unknown> {
  const copy = { ...base };
  delete copy[key];
  Object.defineProperty(copy, key, {
    enumerable: true,
    configurable: true,
    get() {
      c.count += 1;
      return base[key];
    },
  });
  return copy;
}

function revokedProxy(): unknown {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
}

// ---------------------------------------------------------------------------------------------
// I1: commitment and delivery header
// ---------------------------------------------------------------------------------------------

test('binding: matching completed delivery returns exact header and the deferred candidate itself', () => {
  const c = context();
  const candidate = goodCandidate();
  const o = observations(c);
  const bound = validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c, { candidate }), o);
  assert.equal(bound.prepareDigest, c.prepared.commitment.digest);
  assert.equal(bound.deliveryId, DELIVERY_A);
  assert.equal(bound.candidate, candidate); // same reference: not copied, not validated
  assert.deepEqual(Object.keys(bound.observationShell).sort(), Object.keys(o).sort());
  // framing: braces + 8 commas + each quoted key and colon; plus the two scalar header strings.
  const keys = Object.keys(o);
  const framing = 2 + (keys.length - 1) + keys.reduce((n, k) => n + bytes(JSON.stringify(k)) + 1, 0);
  assert.equal(bound.observationHeaderBytes, framing + 66 + 38);
  // no module state: a repeated call is identical
  const again = validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c, { candidate }), o);
  assert.deepEqual(again.observationHeaderBytes, bound.observationHeaderBytes);
});

test('commitment: byte or digest mismatch, shape, size -> delivery-mismatch', () => {
  const c = context();
  const d = delivery(c);
  const o = observations(c);
  const good = commitmentOf(c);
  const bind = (commitment: unknown) => () => validateDeliveryBinding(c.prepared, commitment, d, o);
  validateDeliveryBinding(c.prepared, good, d, o);
  fault(bind({ ...good, canonical: `${good.canonical} ` }), 'delivery-mismatch');
  fault(bind({ ...good, canonical: good.canonical.replace('"', "'") }), 'delivery-mismatch');
  fault(bind({ ...good, digest: h(1) }), 'delivery-mismatch');
  // canonical differs but digest recomputed for the altered bytes: bytes still compared
  const altered = `${good.canonical} `;
  fault(bind({ canonical: altered, digest: sha(altered) }), 'delivery-mismatch');
  fault(bind({ canonical: good.canonical }), 'delivery-mismatch');
  fault(bind({ ...good, extra: 1 }), 'delivery-mismatch');
  fault(bind({ ...good, digest: good.digest.toUpperCase() }), 'delivery-mismatch');
  fault(bind(null), 'delivery-mismatch');
  fault(bind('x'), 'delivery-mismatch');
  fault(bind([good.canonical, good.digest]), 'delivery-mismatch');
  // raw and canonical caps both map to delivery-mismatch
  fault(bind({ ...good, canonical: 'x'.repeat(300 * K) }), 'delivery-mismatch');
  fault(bind({ ...good, canonical: 'x'.repeat(2 * K * K) }), 'delivery-mismatch');
  const counted = counter();
  fault(bind({ canonical: good.canonical, get digest() { counted.count += 1; return good.digest; } }), 'delivery-mismatch');
  assert.equal(counted.count, 0);
});

test('commitment wins over a bad delivery shell, and a bad commitment never touches nested data', () => {
  const c = context();
  const counted = counter();
  const hostile = getterObject(counted);
  fault(
    () =>
      validateDeliveryBinding(
        c.prepared,
        { ...commitmentOf(c), digest: h(2) },
        delivery(c, { status: 'nope', candidate: hostile }),
        observations(c, { stage: hostile }),
      ),
    'delivery-mismatch',
  );
  assert.equal(counted.count, 0);
});

test('delivery header: wrong digest, ID, status, shape -> delivery-mismatch', () => {
  const c = context();
  const o = observations(c);
  const cases: [string, unknown, unknown][] = [
    ['wrong delivery digest', delivery(c, { prepareDigest: h(3) }), o],
    ['wrong observation digest', delivery(c), observations(c, { prepareDigest: h(3) })],
    ['crossed IDs', delivery(c, { deliveryId: DELIVERY_B }), o],
    ['crossed IDs other way', delivery(c), observations(c, { deliveryId: DELIVERY_B })],
    ['unknown status', delivery(c, { status: 'success' }), o],
    ['status number', delivery(c, { status: 1 }), o],
    ['status null', delivery(c, { status: null }), o],
    ['upper-case status', delivery(c, { status: 'Completed' }), o],
    ['digest not SHA syntax', delivery(c, { prepareDigest: 'abc' }), observations(c, { prepareDigest: 'abc' })],
    ['digest upper-case', delivery(c, { prepareDigest: c.prepared.commitment.digest.toUpperCase() }), o],
    ['ID not v4', delivery(c, { deliveryId: '00000000-0000-1000-8000-000000000041' }), observations(c, { deliveryId: '00000000-0000-1000-8000-000000000041' })],
    ['ID number', delivery(c, { deliveryId: 41 }), o],
    ['ID upper-case', delivery(c, { deliveryId: UPPER_ID }), observations(c, { deliveryId: UPPER_ID })],
    ['extra delivery key', delivery(c, { mechanics: [] }), o],
    ['extra observation key', delivery(c), observations(c, { extra: 1 })],
    ['delivery not a record', [], o],
    ['delivery null', null as never, o],
    ['observations array', delivery(c), [] as never],
    ['observations null', delivery(c), null as never],
  ];
  for (const [name, d, obs] of cases) {
    assert.throws(
      () => validateDeliveryBinding(c.prepared, commitmentOf(c), d, obs),
      (e: unknown) => e instanceof NarrativeFault && e.code === 'delivery-mismatch',
      name,
    );
  }
  for (const key of ['status', 'prepareDigest', 'deliveryId']) {
    const d = delivery(c);
    delete d[key];
    fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), d, o), 'delivery-mismatch');
  }
  for (const key of Object.keys(o)) {
    const copy = { ...o };
    delete copy[key];
    fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c), copy), 'delivery-mismatch');
    // a missing observation key is an outer failure even for a matching non-success
    fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c, { status: 'denied', candidate: undefined }), copy), 'delivery-mismatch');
  }
});

test('delivery header: 1 KiB scalar header cap, oversize or malformed -> delivery-mismatch', () => {
  const c = context();
  const o = observations(c);
  const big = 'a'.repeat(1100);
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c, { status: big }), o), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c, { prepareDigest: big }), o), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c, { deliveryId: big }), o), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c), observations(c, { deliveryId: big })), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c), observations(c, { prepareDigest: big })), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c, { status: 'completed\ud800' }), o), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c), observations(c, { deliveryId: `${DELIVERY_A.slice(0, 35)}\udc00` })), 'delivery-mismatch');
  // an object-valued header scalar is never traversed
  const counted = counter();
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c, { status: getterObject(counted) }), o), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c), observations(c, { deliveryId: toJsonValue(counted) })), 'delivery-mismatch');
  assert.equal(counted.count, 0);
});

test('completed requires own candidate key; non-success forbids it', () => {
  const c = context();
  const o = observations(c);
  const noCandidate = delivery(c);
  delete noCandidate['candidate'];
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), noCandidate, o), 'delivery-mismatch');
  // inherited candidate does not count (prototype is Object.prototype only, so a null-prototype key is own)
  for (const status of ['denied', 'failed', 'limit-reached', 'uncertain']) {
    const extra = delivery(c, { status }); // matched IDs, candidate key present
    fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), extra, o), 'delivery-mismatch');
    const undefinedCandidate = delivery(c, { status, candidate: undefined });
    fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), undefinedCandidate, o), 'delivery-mismatch');
    const clean = delivery(c, { status });
    delete clean['candidate'];
    fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), clean, o), 'non-success');
  }
});

test('non-success: missing ID or digest is delivery-mismatch, matched is non-success with zero deep access', () => {
  const c = context();
  const counted = counter();
  const hostileStage = getterObject(counted, stage());
  const hostileLater = trapProxy(counted, []);
  const hostileAliases = accessorArray(counted, [1]);
  const o = observations(c, {
    stage: hostileStage,
    laterSources: hostileLater,
    artifactAliases: hostileAliases,
    scope: toJsonValue(counted),
    view: revokedProxy(),
  });
  for (const status of ['denied', 'failed', 'limit-reached', 'uncertain']) {
    const d = { status, prepareDigest: c.prepared.commitment.digest, deliveryId: DELIVERY_A };
    fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), d, o), 'non-success');
    const missingId: Record<string, unknown> = { status, prepareDigest: d.prepareDigest };
    fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), missingId, o), 'delivery-mismatch');
    fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), { ...d, deliveryId: DELIVERY_B }, o), 'delivery-mismatch');
    fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), { ...d, prepareDigest: h(5) }, o), 'delivery-mismatch');
  }
  assert.equal(counted.count, 0);
});

test('mismatched delivery with nested hostile candidate and observations -> delivery-mismatch, zero access', () => {
  const c = context();
  const counted = counter();
  const d = delivery(c, {
    deliveryId: DELIVERY_B,
    candidate: { get scene() { counted.count += 1; return {}; } },
  });
  const o = observations(c, {
    stage: trapProxy(counted, []),
    laterSources: [accessorArray(counted, [1])],
    scope: getterObject(counted),
  });
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), d, o), 'delivery-mismatch');
  assert.equal(counted.count, 0);
});

test('top-level candidate or stage accessor -> delivery-mismatch, even on mismatch or non-success', () => {
  const c = context();
  const counted = counter();
  const o = observations(c);
  const getterCandidate = topLevelGetter(delivery(c), 'candidate', counted);
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), getterCandidate, o), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), topLevelGetter(delivery(c, { status: 'denied' }), 'candidate', counted), o), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), topLevelGetter(delivery(c, { deliveryId: DELIVERY_B }), 'candidate', counted), o), 'delivery-mismatch');
  const getterStage = topLevelGetter(o, 'stage', counted);
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c), getterStage), 'delivery-mismatch');
  const denied = { status: 'denied', prepareDigest: c.prepared.commitment.digest, deliveryId: DELIVERY_A };
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), denied, getterStage), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), { ...denied, deliveryId: DELIVERY_B }, getterStage), 'delivery-mismatch');
  // proxies as envelopes (including revoked) refuse rather than throw
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), trapProxy(counted, []), o), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c), revokedProxy()), 'delivery-mismatch');
  fault(() => validateDeliveryBinding(c.prepared, commitmentOf(c), revokedProxy(), o), 'delivery-mismatch');
  assert.equal(counted.count, 0);
});

test('matching completed with hostile nested candidate returns without deep access', () => {
  const c = context();
  const counted = counter();
  const hostile = getterObject(counted);
  const bound = validateDeliveryBinding(c.prepared, commitmentOf(c), delivery(c, { candidate: hostile }), observations(c, { stage: hostile, laterSources: trapProxy(counted, []) }));
  assert.equal(bound.candidate, hostile);
  assert.equal(counted.count, 0);
  // the candidate phase then refuses without invoking the getter
  fault(() => parseWriterCandidate(bound.candidate), 'malformed-proposal');
  assert.equal(counted.count, 0);
});

// ---------------------------------------------------------------------------------------------
// I2: candidate shape and bounds
// ---------------------------------------------------------------------------------------------

test('candidate: valid shapes, detached exact output', () => {
  const input = candidateWith({ choices: [choice('a', 'A', 'Do a'), choice('b', 'B', 'Do b', '')] });
  const parsed = parseWriterCandidate(input);
  assert.deepEqual(parsed, input);
  assert.notEqual(parsed, input);
  assert.ok(!Object.hasOwn(parsed.scene.choices[0] as object, 'description'));
  assert.equal(parsed.scene.choices[1]?.description, ''); // empty description permitted
  (parsed.scene.paragraphs as string[]).push('mutated');
  assert.equal((input['scene'] as { paragraphs: string[] }).paragraphs.length, 1);

  const six = Array.from({ length: 6 }, (_, i) => choice(`k${i}`, `Label ${i}`, `Intent ${i}`));
  assert.equal(parseWriterCandidate(candidateWith({ choices: six })).scene.choices.length, 6);
  const withLists = { ...goodCandidate(), evidence: [{ alias: 's1', relation: 'supports' }, { alias: 's32', relation: 'inspiration' }], selectedCandidates: ['a1', 'a32'] };
  assert.deepEqual(parseWriterCandidate(withLists), withLists);
});

test('candidate: strict shape faults -> malformed-proposal', () => {
  const bad = (value: unknown) => fault(() => parseWriterCandidate(value), 'malformed-proposal');
  bad(null);
  bad('x');
  bad([]);
  bad({});
  const { evidence, ...noEvidence } = goodCandidate();
  void evidence;
  bad(noEvidence);
  const { selectedCandidates, ...noSelection } = goodCandidate();
  void selectedCandidates;
  bad(noSelection);
  bad({ ...goodCandidate(), mechanics: [] });
  bad({ ...goodCandidate(), deliveryId: DELIVERY_A });
  bad(candidateWith({ extra: 1 }));
  bad(candidateWith({ title: '   ' }));
  bad(candidateWith({ title: 1 }));
  bad(candidateWith({ title: 'bad\ud800' }));
  bad(candidateWith({ paragraphs: [] }));
  bad(candidateWith({ paragraphs: ['ok', ' '] }));
  bad(candidateWith({ paragraphs: 'text' }));
  bad(candidateWith({ prompt: '' }));
  bad(candidateWith({ choices: [] }));
  bad(candidateWith({ choices: [choice('Bad', 'A', 'B')] }));
  bad(candidateWith({ choices: [choice('1a', 'A', 'B')] }));
  bad(candidateWith({ choices: [choice('a'.repeat(33), 'A', 'B')] }));
  bad(candidateWith({ choices: [choice('', 'A', 'B')] }));
  bad(candidateWith({ choices: [choice('a', ' ', 'B')] }));
  bad(candidateWith({ choices: [choice('a', 'A', '')] }));
  bad(candidateWith({ choices: [{ ...choice('a', 'A', 'B'), description: null }] }));
  bad(candidateWith({ choices: [{ ...choice('a', 'A', 'B'), id: 'x' }] }));
  bad({ ...goodCandidate(), evidence: [{ alias: 's1' }] });
  bad({ ...goodCandidate(), evidence: [{ alias: 's1', relation: 'proves' }] });
  bad({ ...goodCandidate(), evidence: [{ alias: 's33', relation: 'supports' }] });
  bad({ ...goodCandidate(), evidence: [{ alias: 's0', relation: 'supports' }] });
  bad({ ...goodCandidate(), evidence: [{ alias: 'a1', relation: 'supports' }] });
  bad({ ...goodCandidate(), evidence: [{ alias: 's1', relation: 'supports', extra: 1 }] });
  bad({ ...goodCandidate(), selectedCandidates: ['s1'] });
  bad({ ...goodCandidate(), selectedCandidates: ['a33'] });
  bad({ ...goodCandidate(), selectedCandidates: [1] });
});

test('candidate: duplicate keys, normalized labels and intents, aliases -> malformed-proposal', () => {
  const bad = (choices: unknown[]) => fault(() => parseWriterCandidate(candidateWith({ choices })), 'malformed-proposal');
  bad([choice('a', 'One', 'Do one'), choice('a', 'Two', 'Do two')]);
  bad([choice('a', 'Walk', 'Do one'), choice('b', '  wALK ', 'Do two')]);
  bad([choice('a', 'Walk  home', 'Do one'), choice('b', 'walk home', 'Do two')]);
  bad([choice('a', 'One', 'Go  to\tthe market'), choice('b', 'Two', ' go to the MARKET ')]);
  // distinct after normalization are fine; original text preserved
  const ok = parseWriterCandidate(candidateWith({ choices: [choice('a', ' Walk ', 'Go home'), choice('b', 'Run', 'Go  home now')] }));
  assert.equal(ok.scene.choices[0]?.label, ' Walk ');
  fault(() => parseWriterCandidate({ ...goodCandidate(), evidence: [{ alias: 's1', relation: 'supports' }, { alias: 's1', relation: 'inspiration' }] }), 'malformed-proposal');
  fault(() => parseWriterCandidate({ ...goodCandidate(), selectedCandidates: ['a1', 'a1'] }), 'malformed-proposal');
});

test('candidate: bounds exact accepted, one over -> limit-exceeded', () => {
  const ok = (scene: Record<string, unknown>) => parseWriterCandidate(candidateWith(scene));
  const over = (scene: Record<string, unknown>) => fault(() => parseWriterCandidate(candidateWith(scene)), 'limit-exceeded');
  ok({ title: 'a'.repeat(160) });
  over({ title: 'a'.repeat(161) });
  ok({ title: 'é'.repeat(100) }); // 200 bytes
  over({ title: 'é'.repeat(101) }); // 202 bytes, 101 scalars
  ok({ title: '𝒜'.repeat(50) }); // 200 bytes, 50 scalars
  over({ title: '𝒜'.repeat(51) }); // 204 bytes, 51 scalars
  ok({ paragraphs: ['p'.repeat(2048)] });
  over({ paragraphs: ['p'.repeat(2049)] });
  ok({ paragraphs: ['é'.repeat(1024)] }); // 2048 bytes
  over({ paragraphs: ['é'.repeat(1025)] });
  ok({ paragraphs: Array.from({ length: 12 }, () => 'p') });
  over({ paragraphs: Array.from({ length: 13 }, () => 'p') });
  ok({ paragraphs: Array.from({ length: 6 }, () => 'p'.repeat(2048)) }); // 12 KiB combined
  over({ paragraphs: [...Array.from({ length: 6 }, () => 'p'.repeat(2048)), 'p'] }); // 12 KiB + 1
  ok({ prompt: 'q'.repeat(500) });
  over({ prompt: 'q'.repeat(501) });
  ok({ choices: Array.from({ length: 6 }, (_, i) => choice(`k${i}`, `L${i}`, `I${i}`)) });
  over({ choices: Array.from({ length: 7 }, (_, i) => choice(`k${i}`, `L${i}`, `I${i}`)) });
  ok({ choices: [choice('a', 'l'.repeat(120), 'i'.repeat(500), 'd'.repeat(500))] });
  over({ choices: [choice('a', 'l'.repeat(121), 'i')] });
  over({ choices: [choice('a', 'l', 'i'.repeat(501))] });
  over({ choices: [choice('a', 'l', 'i', 'd'.repeat(501))] });
  const eight = Array.from({ length: 8 }, (_, i) => ({ alias: `s${i + 1}`, relation: 'inspiration' }));
  parseWriterCandidate({ ...goodCandidate(), evidence: eight });
  fault(() => parseWriterCandidate({ ...goodCandidate(), evidence: [...eight, { alias: 's9', relation: 'inspiration' }] }), 'limit-exceeded');
  parseWriterCandidate({ ...goodCandidate(), selectedCandidates: ['a1', 'a2', 'a3', 'a4'] });
  fault(() => parseWriterCandidate({ ...goodCandidate(), selectedCandidates: ['a1', 'a2', 'a3', 'a4', 'a5'] }), 'limit-exceeded');
});

test('candidate: raw 20 KiB cap -> limit-exceeded; hostile candidate -> malformed-proposal, zero access', () => {
  // valid in every typed bound but over 20 KiB raw (12 x 2 KiB paragraphs)
  fault(() => parseWriterCandidate(candidateWith({ paragraphs: Array.from({ length: 12 }, () => 'p'.repeat(2048)) })), 'limit-exceeded');
  fault(() => parseWriterCandidate(candidateWith({ prompt: 'q'.repeat(21 * K) })), 'limit-exceeded');
  const counted = counter();
  const hostile: unknown[] = [
    getterObject(counted),
    { ...goodCandidate(), scene: accessorArray(counted, [1]) },
    { ...goodCandidate(), evidence: trapProxy(counted, []) },
    trapProxy(counted, []),
    revokedProxy(),
    { ...goodCandidate(), selectedCandidates: [toJsonValue(counted)] },
    topLevelGetter(goodCandidate(), 'scene', counted),
    Object.create({ scene: 1 }),
  ];
  for (const value of hostile) fault(() => parseWriterCandidate(value), 'malformed-proposal');
  assert.equal(counted.count, 0);
});

// ---------------------------------------------------------------------------------------------
// I3-I5: observations, evidence, crossed same-preparation histories
// ---------------------------------------------------------------------------------------------

const TEXT_A = 'The ferry leaves at dawn.';
const TEXT_B = 'The bell tolls at noon.';

test('correct initial and late evidence resolve exact E tuples in candidate order', () => {
  const c = context();
  const o = observations(c, { laterSources: [lateRow('s2', late(21, TEXT_A))] });
  const d = delivery(c, { candidate: evidenceCandidate([['s2', 'inspiration'], ['s1', 'supports']]) });
  const result = run(c, d, o);
  assert.deepEqual(result.evidence, [expectE(21, TEXT_A, 'inspiration'), expectE(20, WORLD_TEXT, 'supports')]);
  assert.equal(result.observations.prepareDigest, c.prepared.commitment.digest);
  assert.equal(result.observations.deliveryId, DELIVERY_A);
  assert.deepEqual(result.observations.scope, scope());
  assert.deepEqual(result.observations.view, view());
  assert.deepEqual(result.observations.grants, grants());
  assert.equal(result.observations.stageId, STAGE);
  assert.deepEqual(result.observations.stage, stage());
  assert.deepEqual(result.observations.laterSources, [lateRow('s2', late(21, TEXT_A))]);
  assert.deepEqual(result.observations.artifactAliases, []);
  // detached from caller input and from the prepared context
  assert.notEqual(result.observations.laterSources[0], (o['laterSources'] as unknown[])[0]);
  assert.equal(c.registry.ids.size, 1);
  assert.equal(c.presentedByAlias.size, 1);
  assert.ok(!c.presentedByAlias.has('s2'));
  // a second call with the same inputs repeats exactly (no shared state)
  assert.deepEqual(run(c, d, o).evidence, result.evidence);
  // empty candidate evidence is valid; late rows need not be cited
  assert.deepEqual(run(c, delivery(c), o).evidence, []);
});

test('same preparation, distinct delivery histories: correct pairs map, both crossed pairs refuse', () => {
  const c = context();
  const lateA = late(21, TEXT_A);
  const lateB = late(22, TEXT_B);
  const dA = delivery(c, { deliveryId: DELIVERY_A, candidate: evidenceCandidate([['s2', 'supports']]) });
  const dB = delivery(c, { deliveryId: DELIVERY_B, candidate: evidenceCandidate([['s2', 'supports']]) });
  const oA = observations(c, { deliveryId: DELIVERY_A, laterSources: [lateRow('s2', lateA)] });
  const oB = observations(c, { deliveryId: DELIVERY_B, laterSources: [lateRow('s2', lateB)] });
  assert.deepEqual(run(c, dA, oA).evidence, [expectE(21, TEXT_A, 'supports')]);
  assert.deepEqual(run(c, dB, oB).evidence, [expectE(22, TEXT_B, 'supports')]);
  fault(() => run(c, dA, oB), 'delivery-mismatch');
  fault(() => run(c, dB, oA), 'delivery-mismatch');
});

test('same alias N maps to different sources by history; crossing aliases within a history is not allowed', () => {
  const c = context();
  const lateA = late(21, TEXT_A);
  const lateB = late(22, TEXT_B);
  const oX = observations(c, { deliveryId: DELIVERY_A, laterSources: [lateRow('s2', lateA), lateRow('s3', lateB)] });
  const oY = observations(c, { deliveryId: DELIVERY_B, laterSources: [lateRow('s2', lateB), lateRow('s3', lateA)] });
  const cand = (alias: string) => evidenceCandidate([[alias, 'supports']]);
  assert.deepEqual(run(c, delivery(c, { candidate: cand('s2') }), oX).evidence, [expectE(21, TEXT_A, 'supports')]);
  assert.deepEqual(run(c, delivery(c, { candidate: cand('s3') }), oX).evidence, [expectE(22, TEXT_B, 'supports')]);
  const dY = (alias: string) => delivery(c, { deliveryId: DELIVERY_B, candidate: cand(alias) });
  assert.deepEqual(run(c, dY('s2'), oY).evidence, [expectE(22, TEXT_B, 'supports')]);
  assert.deepEqual(run(c, dY('s3'), oY).evidence, [expectE(21, TEXT_A, 'supports')]);
  fault(() => run(c, delivery(c, { candidate: cand('s2') }), oY), 'delivery-mismatch');
  fault(() => run(c, dY('s2'), oX), 'delivery-mismatch');
  // swapped alias order inside one history breaks monotonic allocation
  fault(
    () => run(c, delivery(c), observations(c, { laterSources: [lateRow('s3', lateA), lateRow('s2', lateB)] })),
    'evidence-mismatch',
  );
});

test('evidence alias faults -> evidence-mismatch', () => {
  const c = context();
  const o = observations(c, { laterSources: [lateRow('s2', late(21, TEXT_A))] });
  const withEvidence = (entries: [string, string][]) => () => run(c, delivery(c, { candidate: evidenceCandidate(entries) }), o);
  fault(withEvidence([['s3', 'supports']]), 'evidence-mismatch'); // never presented
  fault(withEvidence([['s32', 'inspiration']]), 'evidence-mismatch'); // guessed
  withEvidence([['s1', 'supports'], ['s2', 'supports']])();
  // a bare candidate alias is not a source alias
  fault(() => run(c, delivery(c, { candidate: { ...goodCandidate(), selectedCandidates: [] , evidence: [{ alias: 'a1', relation: 'supports' }] } }), o), 'malformed-proposal');
});

test('relation rules: supports, attributed-report, inspiration against role and authority', () => {
  const c = context();
  const cases: [string, Parameters<typeof projection>[2], Record<string, boolean>][] = [
    ['world source', { role: 'world-reference', authority: 'source', purpose: 'world' }, { supports: true, 'attributed-report': false, inspiration: true }],
    ['rule source', { role: 'rule-reference', authority: 'source', purpose: 'rule' }, { supports: true, 'attributed-report': false, inspiration: true }],
    ['canon lore', { role: 'lore', authority: 'canon', purpose: null }, { supports: true, 'attributed-report': false, inspiration: true }],
    ['canon identity', { role: 'identity', authority: 'canon', purpose: null }, { supports: true, 'attributed-report': false, inspiration: true }],
    ['canon passage', { role: 'source-passage', authority: 'canon', purpose: null }, { supports: true, 'attributed-report': false, inspiration: true }],
    ['attributed lore', { role: 'lore', authority: 'attributed', purpose: null }, { supports: false, 'attributed-report': true, inspiration: true }],
    ['private possibility', { role: 'private-possibility', authority: 'noncanonical', purpose: null }, { supports: false, 'attributed-report': false, inspiration: true }],
    ['premise', { role: 'premise', authority: 'source', purpose: null }, { supports: false, 'attributed-report': false, inspiration: true }],
    ['orientation', { role: 'orientation', authority: 'source', purpose: null }, { supports: false, 'attributed-report': false, inspiration: true }],
  ];
  for (const [name, options, expected] of cases) {
    const o = observations(c, { laterSources: [lateRow('s2', late(30, `Source text for ${name}.`, options))] });
    const projectionId = options?.role === 'source-passage' ? 'passage-text.v1' : 'markdown.v1';
    for (const [relation, allowed] of Object.entries(expected)) {
      const d = delivery(c, { candidate: evidenceCandidate([['s2', relation]]) });
      if (allowed) {
        assert.deepEqual(run(c, d, o).evidence, [expectE(30, `Source text for ${name}.`, relation, projectionId)], `${name} ${relation}`);
      } else {
        assert.throws(
          () => run(c, d, o),
          (e: unknown) => e instanceof NarrativeFault && e.code === 'evidence-mismatch',
          `${name} ${relation}`,
        );
      }
    }
  }
});

test('resolveEvidence: duplicate consultation/relation pair refused; same source with a distinct relation allowed', () => {
  const p = late(30, 'Source.');
  const map = new Map<string, never>([['s1', p as never], ['s2', p as never]]);
  const cand = (entries: [string, string][]) => ({
    scene: (goodCandidate()['scene'] as never),
    evidence: entries.map(([alias, relation]) => ({ alias, relation })) as never,
    selectedCandidates: [],
  });
  fault(() => resolveEvidence(cand([['s1', 'supports'], ['s2', 'supports']]), map), 'evidence-mismatch');
  const both = resolveEvidence(cand([['s1', 'supports'], ['s2', 'inspiration']]), map);
  assert.deepEqual(both, [expectE(30, 'Source.', 'supports'), expectE(30, 'Source.', 'inspiration')]);
  fault(() => resolveEvidence(cand([['s9', 'supports']]), map), 'evidence-mismatch');
  assert.deepEqual(resolveEvidence(cand([]), map), []);
  // output is freshly allocated per call
  const first = resolveEvidence(cand([['s1', 'supports']]), map);
  const second = resolveEvidence(cand([['s1', 'supports']]), map);
  assert.notEqual(first[0], second[0]);
  (first[0] as unknown as unknown[])[0] = 'mutated';
  assert.deepEqual(second[0], expectE(30, 'Source.', 'supports'));
});

test('late source row faults -> evidence-mismatch (alias, descriptor, required flag, registry, range)', () => {
  const c = context();
  const run1 = (rows: unknown[]) => () => run(c, delivery(c), observations(c, { laterSources: rows }));
  run1([lateRow('s2', late(21, TEXT_A))])();

  // alias continuity
  fault(run1([lateRow('s3', late(21, TEXT_A))]), 'evidence-mismatch');
  fault(run1([lateRow('s1', late(21, TEXT_A))]), 'evidence-mismatch'); // overwrites an initial alias
  fault(run1([lateRow('s2', late(21, TEXT_A)), lateRow('s2', late(22, TEXT_B))]), 'evidence-mismatch');
  fault(run1([lateRow('x2', late(21, TEXT_A))]), 'evidence-mismatch');
  fault(run1([lateRow('a2', late(21, TEXT_A))]), 'evidence-mismatch');

  // descriptor: absent, unselected, other revision/digest/tool/guidance, wrong capability
  fault(run1([['s2', late(21, TEXT_A)]]), 'evidence-mismatch');
  fault(run1([['s2', late(21, TEXT_A), null]]), 'evidence-mismatch');
  fault(run1([['s2', late(21, TEXT_A), ['library.read', 1, h(17), 'library_read']]]), 'evidence-mismatch');
  fault(run1([lateRow('s2', late(21, TEXT_A), (capCreate() as unknown[]).slice(0, 5))]), 'evidence-mismatch');
  const changed = (index: number, value: unknown) => {
    const ref = readRef();
    ref[index] = value;
    return ref;
  };
  fault(run1([lateRow('s2', late(21, TEXT_A), changed(1, 2))]), 'evidence-mismatch');
  fault(run1([lateRow('s2', late(21, TEXT_A), changed(2, h(18)))]), 'evidence-mismatch');
  fault(run1([lateRow('s2', late(21, TEXT_A), changed(3, 'library_other'))]), 'evidence-mismatch');
  fault(run1([lateRow('s2', late(21, TEXT_A), changed(4, sha('other guidance')))]), 'evidence-mismatch');
  fault(run1([lateRow('s2', late(21, TEXT_A), changed(0, 'library.find'))]), 'evidence-mismatch');
  // a selected non-read capability still cannot introduce a consultation alias
  const cont = context(continuationInput());
  fault(
    () => run(cont, delivery(cont), observations(cont, { laterSources: [lateRow('s2', late(21, TEXT_A), (capCreate() as unknown[]).slice(0, 5))] })),
    'evidence-mismatch',
  );
  run(cont, delivery(cont), observations(cont, { laterSources: [lateRow('s2', late(21, TEXT_A))] }));

  // required flag must be false for a later row
  fault(run1([lateRow('s2', late(21, TEXT_A, { required: true }))]), 'evidence-mismatch');

  // reused or duplicate consultation IDs
  fault(run1([lateRow('s2', late(20, TEXT_A))]), 'evidence-mismatch');
  fault(run1([lateRow('s2', late(21, TEXT_A)), lateRow('s3', late(21, TEXT_B))]), 'evidence-mismatch');

  // same exact source/range may have a new consultation ID when its meaning agrees (no new alias reuse)
  const again = run(c, delivery(c, { candidate: evidenceCandidate([['s2', 'supports']]) }), observations(c, { laterSources: [lateRow('s2', late(23, WORLD_TEXT, { offsetKey: 120 }))] }));
  assert.deepEqual(again.evidence, [[[view(), uuid(7), uuid(120)], 'supports', 'markdown.v1', 0, scalars(WORLD_TEXT), uuid(23), sha(WORLD_TEXT)]]);
  // conflicting metadata or bytes for the same exact range refuses even when unused
  fault(run1([lateRow('s2', late(23, WORLD_TEXT, { offsetKey: 120, timeLabel: 'historical' }))]), 'evidence-mismatch');
  fault(run1([lateRow('s2', late(23, 'The harbor market closes at sunrise', { offsetKey: 120 }))]), 'evidence-mismatch');
  assert.equal(scalars('The harbor market closes at sunrise'), scalars(WORLD_TEXT));

  // projection integrity: hash, length, scope, view, grants, role matrix, projection id
  const tamper = (edit: (p: Row) => void) => {
    const p = late(21, TEXT_A);
    edit(p);
    return run1([lateRow('s2', p)]);
  };
  fault(tamper((p) => { (p[1] as unknown[])[6] = h(9); }), 'evidence-mismatch');
  fault(tamper((p) => { (p[1] as unknown[])[5] = scalars(TEXT_A) + 1; }), 'evidence-mismatch');
  fault(tamper((p) => { (p[1] as unknown[])[5] = 0; }), 'evidence-mismatch');
  fault(tamper((p) => { (p[1] as unknown[])[4] = -1; }), 'evidence-mismatch');
  fault(tamper((p) => { (p[1] as unknown[])[1] = ['someone-else', uuid(1), uuid(2), uuid(3)]; }), 'evidence-mismatch');
  fault(tamper((p) => { (p[1] as unknown[])[7] = [[uuid(7), uuid(8), 2, uuid(9), 1]]; }), 'evidence-mismatch');
  fault(tamper((p) => { (p[1] as unknown[])[7] = []; }), 'evidence-mismatch');
  fault(tamper((p) => { p[3] = 'canon'; }), 'evidence-mismatch'); // world-reference with canon authority
  fault(tamper((p) => { (p[1] as unknown[])[3] = 'passage-text.v1'; }), 'evidence-mismatch');
  fault(() => run(c, delivery(c), observations(c, { laterSources: [lateRow('s2', late(21, TEXT_A, { view: [[uuid(4), uuid(5), h(6), 'library.root.v1'], [uuid(6), h(6)]] }))] })), 'evidence-mismatch');

  // malformed rows: shape
  fault(run1([[]]), 'evidence-mismatch');
  fault(run1(['s2']), 'evidence-mismatch');
  fault(run1([[...lateRow('s2', late(21, TEXT_A)), 1]]), 'evidence-mismatch');
  fault(() => run(c, delivery(c), observations(c, { laterSources: {} })), 'evidence-mismatch');
  fault(() => run(c, delivery(c), observations(c, { laterSources: null })), 'evidence-mismatch');
});

test('combined registry covers omitted initial projections and the 32 record cap', () => {
  const c = context(withFields(stressInput(), { eligibleDescriptors: [capRead()] }));
  const presentedIds = new Set([...c.presentedByAlias.values()].map((p) => (p[1] as unknown as string[])[0]));
  const omitted = c.input.projections.filter((p) => !presentedIds.has(p[1][0]));
  assert.ok(omitted.length > 0, 'stress fixture must omit at least one optional projection');
  const next = `s${c.presentedByAlias.size + 1}`;
  const omittedId = omitted[0]![1][0];
  const row = (p: Row) => () => run(c, delivery(c), observations(c, { laterSources: [lateRow(next, p)] }));
  // reusing an omitted initial consultation ID refuses
  const numeric = Number(omittedId.slice(-12));
  fault(row(projection(numeric, 'é'.repeat(1000))), 'evidence-mismatch');
  // same exact range as an omitted record with new ID but conflicting bytes refuses even if unused
  fault(row(projection(90, 'è'.repeat(1000), { offsetKey: numeric + 100 })), 'evidence-mismatch');
  // agreeing meaning with a fresh ID is accepted
  row(projection(90, 'é'.repeat(1000), { offsetKey: numeric + 100 }))();

  // cap: 8 initial + late rows <= 32 total records
  const small = context();
  const rows = (n: number) => Array.from({ length: n }, (_, i) => lateRow(`s${i + 2}`, late(100 + i, `Fact ${i}.`)));
  run(small, delivery(small), observations(small, { laterSources: rows(31) })); // 1 + 31 = 32
  // 32 late rows need alias s33, outside the s1..s32 alias syntax: the row shape fails first (evidence-mismatch).
  fault(() => run(small, delivery(small), observations(small, { laterSources: rows(32) })), 'evidence-mismatch');
  fault(() => run(small, delivery(small), observations(small, { laterSources: rows(33) })), 'limit-exceeded'); // > 32 rows
});

test('outer binding: scope/view/grants/stageId mismatch or shape -> delivery-mismatch before deeper capture', () => {
  const c = context();
  const counted = counter();
  const hostileLater = [accessorArray(counted, [1])];
  const bad = (fields: Record<string, unknown>) =>
    fault(() => run(c, delivery(c), observations(c, { laterSources: hostileLater, stage: getterObject(counted), ...fields })), 'delivery-mismatch');
  bad({ scope: ['fixture-owner', uuid(1), uuid(2), uuid(99)] });
  bad({ scope: ['other', uuid(1), uuid(2), uuid(3)] });
  bad({ view: [[uuid(4), uuid(5), h(5), 'library.root.v1'], [uuid(6), h(7)]] });
  bad({ grants: [] });
  bad({ grants: [[uuid(7), uuid(8), 1, uuid(9), 2]] });
  bad({ stageId: uuid(77) });
  bad({ scope: 'x' });
  bad({ scope: [] });
  bad({ view: null });
  bad({ grants: {} });
  bad({ stageId: 5 });
  bad({ stageId: 'not-a-uuid' });
  assert.equal(counted.count, 0);
});

test('mixed-invalid ordering: evidence before stage, delivery before evidence, candidate before observations', () => {
  const c = context();
  const counted = counter();
  const goodLater = [lateRow('s2', late(21, TEXT_A))];
  const badHashRow = (() => {
    const p = late(21, TEXT_A);
    (p[1] as unknown[])[6] = h(9);
    return lateRow('s2', p);
  })();

  // incorrect late slice hash + malformed stage -> evidence-mismatch (stage never captured)
  fault(() => run(c, delivery(c), observations(c, { laterSources: [badHashRow], stage: { ...stage(), state: 'bogus' } })), 'evidence-mismatch');
  fault(() => run(c, delivery(c), observations(c, { laterSources: [badHashRow], stage: getterObject(counted) })), 'evidence-mismatch');
  // evidence resolution failure + malformed stage and aliases -> evidence-mismatch
  fault(
    () => run(c, delivery(c, { candidate: evidenceCandidate([['s9', 'supports']]) }), observations(c, { laterSources: goodLater, stage: 5, artifactAliases: 5 })),
    'evidence-mismatch',
  );
  // valid evidence + malformed stage -> selection-mismatch
  const evidenceDelivery = delivery(c, { candidate: evidenceCandidate([['s2', 'supports']]) });
  fault(() => run(c, evidenceDelivery, observations(c, { laterSources: goodLater, stage: { ...stage(), state: 'bogus' } })), 'selection-mismatch');
  fault(() => run(c, evidenceDelivery, observations(c, { laterSources: goodLater, stage: { ...stage(), extra: 1 } })), 'selection-mismatch');
  fault(() => run(c, evidenceDelivery, observations(c, { laterSources: goodLater, stage: 'x' })), 'selection-mismatch');
  fault(() => run(c, evidenceDelivery, observations(c, { laterSources: goodLater, stage: getterObject(counted) })), 'selection-mismatch');
  fault(() => run(c, evidenceDelivery, observations(c, { laterSources: goodLater, artifactAliases: 'x' })), 'selection-mismatch');
  fault(() => run(c, evidenceDelivery, observations(c, { laterSources: goodLater, artifactAliases: [['a1']] })), 'selection-mismatch');
  fault(() => run(c, evidenceDelivery, observations(c, { laterSources: goodLater, artifactAliases: [accessorArray(counted, [1])] })), 'selection-mismatch');
  // lateSources nested getter -> evidence-mismatch; stage nested getter -> selection-mismatch
  fault(() => run(c, delivery(c), observations(c, { laterSources: [getterObject(counted)] })), 'evidence-mismatch');
  fault(() => run(c, delivery(c), observations(c, { laterSources: [lateRow('s2', getterObject(counted) as never)] })), 'evidence-mismatch');
  fault(() => run(c, delivery(c), observations(c, { laterSources: trapProxy(counted, []) })), 'evidence-mismatch');
  // bad outer binding + bad stage -> delivery-mismatch; crossed IDs + bad everything -> delivery-mismatch
  fault(() => run(c, evidenceDelivery, observations(c, { stageId: uuid(77), laterSources: [badHashRow], stage: 'x' })), 'delivery-mismatch');
  fault(() => run(c, delivery(c, { deliveryId: DELIVERY_B }), observations(c, { laterSources: [badHashRow], stage: 'x' })), 'delivery-mismatch');
  // matched completed + malformed candidate + bad later source and stage -> malformed-proposal
  fault(
    () => run(c, delivery(c, { candidate: { ...goodCandidate(), evidence: undefined } }), observations(c, { laterSources: [badHashRow], stage: 'x' })),
    'malformed-proposal',
  );
  // raw candidate > 20 KiB + bad observations -> limit-exceeded
  fault(
    () => run(c, delivery(c, { candidate: candidateWith({ paragraphs: Array.from({ length: 12 }, () => 'p'.repeat(2048)) }) }), observations(c, { laterSources: [badHashRow], stage: 'x' })),
    'limit-exceeded',
  );
  // matched non-success with malformed deep fields -> non-success
  const denied = { status: 'denied', prepareDigest: c.prepared.commitment.digest, deliveryId: DELIVERY_A };
  fault(() => run(c, denied, observations(c, { laterSources: [badHashRow], stage: 'x', artifactAliases: getterObject(counted) })), 'non-success');
  // wrong commitment bytes + otherwise valid -> delivery-mismatch
  fault(() => run(c, delivery(c), observations(c), { ...commitmentOf(c), canonical: 'x' }), 'delivery-mismatch');
  assert.equal(counted.count, 0);
});

test('valid evidence with a foreign nested stage ID and valid stage rows binds; selection is a later phase', () => {
  const c = context();
  const o = observations(c, { stage: { ...stage(), stageId: uuid(77), fence: 3, state: 'sealed', pending: true } });
  const result = run(c, delivery(c), o);
  assert.equal(result.observations.stage.stageId, uuid(77));
  assert.equal(result.observations.stage.fence, 3);
  assert.equal(result.observations.stage.state, 'sealed');
  assert.equal(result.observations.stageId, STAGE);
});

test('artifact alias rows: valid row binds exact detached tuples', () => {
  const c = context();
  const artifact = [STAGE, uuid(60), uuid(61)];
  const active = [artifact, 'candidate', 'story', 'scenes/one.md', null, [uuid(12), uuid(62), h(62), 1], 'lore', 'canon', [['reserved-scene.v1', uuid(11)]]];
  const aliasRow = ['a1', artifact, ['workbench.create-candidate', 1, h(19), 'create_candidate', sha('Prepare a private candidate.')]];
  const result = run(c, delivery(c), observations(c, { stage: { ...stage(), fence: 1, activeArtifacts: [active] }, artifactAliases: [aliasRow] }));
  assert.deepEqual(result.observations.stage.activeArtifacts, [active]);
  assert.deepEqual(result.observations.artifactAliases, [aliasRow]);
});

test('raw 128 KiB and canonical 64 KiB observation bounds -> limit-exceeded', () => {
  const c = context();
  const rows = (n: number, from = 200) =>
    Array.from({ length: n }, (_, i) => lateRow(`s${i + 2}`, late(from + i, 'a'.repeat(4096))));
  // control: roughly 52 KiB of late rows is within both caps
  run(c, delivery(c), observations(c, { laterSources: rows(10) }));
  // typed aggregate over 64 KiB (15 rows is about 77 KiB) but raw well under 128 KiB
  fault(() => run(c, delivery(c), observations(c, { laterSources: rows(15) })), 'limit-exceeded');
  // raw stage field after valid evidence pushes the shared raw budget past 128 KiB
  const bigPath = 'p'.repeat(40 * K);
  const bigStage = {
    ...stage(),
    fence: 1,
    activeArtifacts: [[[STAGE, uuid(60), uuid(61)], 'candidate', 'story', bigPath, null, [uuid(12), uuid(62), h(62), 1], null, null, []]],
  };
  fault(() => run(c, delivery(c), observations(c, { laterSources: rows(20), stage: bigStage })), 'limit-exceeded');
  // a single oversize raw field alone also exceeds the shared budget
  const hugeStage = {
    ...stage(),
    activeArtifacts: [[[STAGE, uuid(60), uuid(61)], 'candidate', 'story', 'p'.repeat(130 * K), null, [uuid(12), uuid(62), h(62), 1], null, null, []]],
  };
  fault(() => run(c, delivery(c), observations(c, { stage: hugeStage })), 'limit-exceeded');
  // evidence mismatch still wins over a later raw overflow
  fault(() => run(c, delivery(c, { candidate: evidenceCandidate([['s9', 'supports']]) }), observations(c, { laterSources: rows(2), stage: hugeStage })), 'evidence-mismatch');
  // the raw cap applies to the outer fields too: an oversize raw scope field is limit, not mismatch
  fault(() => run(c, delivery(c), observations(c, { scope: ['x'.repeat(200 * K), uuid(1), uuid(2), uuid(3)] })), 'limit-exceeded');
});
