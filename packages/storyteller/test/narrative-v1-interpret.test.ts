import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { RefusalCode } from '../src/narrative-v1/contracts.js';
import { interpretNarrative } from '../src/narrative-v1/interpret.js';
import { prepareNarrative } from '../src/narrative-v1/prepare.js';
import {
  K,
  RESERVED,
  STAGE,
  WORLD_TEXT,
  accessorArray,
  capCreate,
  capRead,
  continuationInput,
  counter,
  descriptor,
  grants,
  h,
  openingInput,
  projection,
  scalars,
  scope,
  sha,
  stressInput,
  trapProxy,
  uuid,
  view,
  withFields,
  without,
} from './narrative-v1-fixtures.js';
import type { Counter, Input, Row } from './narrative-v1-fixtures.js';

// ---------------------------------------------------------------------------------------------
// Local builders. Expected values are built independently of src: own JSON tuples, own SHA.
// ---------------------------------------------------------------------------------------------

const OPENING_BODY_DIGEST = 'e0b05ff0ee8c2a0702453a1e9338e49657b8c295ef8f4a1d5779c8752ab86948';
const CONTINUATION_BODY_DIGEST = '9b9a10ec141e61daa504c865167d64e075a4c5b92633e3a93af3c1b7806927c8';

const D70 = uuid(70);
const D71 = uuid(71);
const D72 = uuid(72);
const D73 = uuid(73);

type Prepared = { digest: string; canonical: string };

function prep(input: Input): Prepared {
  const result = prepareNarrative(input);
  assert.equal(result.status, 'prepared', JSON.stringify(result));
  if (result.status !== 'prepared') throw new Error('unreachable');
  return { digest: result.value.commitment.digest, canonical: result.value.commitment.canonical };
}

function commit(p: Prepared): { canonical: string; digest: string } {
  return { canonical: p.canonical, digest: p.digest };
}

const SCENE = {
  title: 'At the harbor',
  paragraphs: ['A ferry bell sounds across the water.'],
  prompt: 'What do you do?',
  choices: [
    { localKey: 'walk', label: 'Walk to the market', intent: 'Go to the harbor market.' },
    { localKey: 'stay', label: 'Stay by the water', intent: 'Remain on the quay.' },
  ],
};
const MARKET_SCENE = {
  ...SCENE,
  title: 'The market',
  paragraphs: ['You reach the quay-side stalls before sunset.'],
};

type Cand = {
  scene: Record<string, unknown>;
  evidence: { alias: string; relation: string }[];
  selectedCandidates: string[];
};

function cand(
  scene: Record<string, unknown> = SCENE,
  evidence: [string, string][] = [],
  selected: string[] = [],
): Cand {
  return {
    scene: structuredClone(scene),
    evidence: evidence.map(([alias, relation]) => ({ alias, relation })),
    selectedCandidates: [...selected],
  };
}

function delivery(p: Prepared, id: string, candidate: unknown, status = 'completed'): Record<string, unknown> {
  const d: Record<string, unknown> = { status, prepareDigest: p.digest, deliveryId: id };
  if (status === 'completed') d['candidate'] = candidate;
  return d;
}

function stageOf(fence = 0, rows: unknown[] = [], over: Record<string, unknown> = {}): Record<string, unknown> {
  return { stageId: STAGE, fence, state: 'open', pending: false, activeArtifacts: rows, ...over };
}

function obs(p: Prepared, id: string, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    prepareDigest: p.digest,
    deliveryId: id,
    scope: scope(),
    view: view(),
    grants: grants(),
    stageId: STAGE,
    stage: stageOf(),
    laterSources: [],
    artifactAliases: [],
    ...fields,
  };
}

function readRef(): Row {
  return (capRead() as unknown[]).slice(0, 5);
}
function createRef(): Row {
  return (capCreate() as unknown[]).slice(0, 5);
}
function lateRow(alias: string, p: Row): Row {
  return [alias, p, readRef()];
}

/** Independent expected E for `projection(n, text)` (record uuid(n), member uuid(n+100)). */
function expectE(n: number, text: string, relation = 'supports'): unknown[] {
  return [[view(), uuid(7), uuid(n + 100)], relation, 'markdown.v1', 0, scalars(text), uuid(n), sha(text)];
}
const WORLD_E = (): unknown[] => expectE(20, WORLD_TEXT);

function art(n: number): Row {
  return [STAGE, uuid(n), uuid(n + 1)];
}

/** Active candidate row, positions per ActiveArtifact; `over` replaces by index. */
function row(a: Row, over: Record<number, unknown> = {}): unknown[] {
  const r: unknown[] = [
    a,
    'candidate',
    'story',
    `notes/${String(a[1])}.md`,
    null,
    [uuid(12), a[1], h(80), 1],
    'lore',
    'canon',
    [WORLD_E(), ['reserved-scene.v1', RESERVED]],
  ];
  for (const [index, value] of Object.entries(over)) r[Number(index)] = value;
  return r;
}

function aliasRow(index: number, a: Row, ref: Row = createRef()): Row {
  return [`a${index}`, a, ref];
}

type Expected = {
  fence: number;
  scene: Record<string, unknown>;
  A: unknown[];
  E: unknown[];
  deliveryId: string;
};

/** Independent body: tuple, canonical text, digest and value record. */
function expectedBody(p: Prepared, x: Expected) {
  const sceneTuple = [
    x.scene['title'],
    x.scene['paragraphs'],
    x.scene['prompt'],
    (x.scene['choices'] as Record<string, unknown>[]).map((c) => [
      c['localKey'],
      c['label'],
      c['intent'],
      c['description'] ?? null,
    ]),
  ];
  const tuple = [
    'storyteller.body.v1',
    scope(),
    view(),
    grants(),
    RESERVED,
    STAGE,
    x.fence,
    h(99),
    p.digest,
    x.deliveryId,
    sceneTuple,
    x.A,
    x.E,
  ];
  const canonical = JSON.stringify(tuple);
  return {
    canonical,
    digest: sha(canonical),
    value: {
      scope: scope(),
      view: view(),
      grants: grants(),
      reservedSceneId: RESERVED,
      stageId: STAGE,
      fence: x.fence,
      inputDigest: h(99),
      prepareDigest: p.digest,
      deliveryId: x.deliveryId,
      scene: x.scene,
      selectedArtifacts: x.A,
      evidence: x.E,
      commitment: { canonical, digest: sha(canonical) },
    },
  };
}

function run(input: unknown, p: Prepared, d: unknown, o: unknown, commitment: unknown = commit(p)) {
  return interpretNarrative(input, commitment, d, o);
}

function refused(result: unknown, code: RefusalCode, label = ''): void {
  assert.deepEqual(result, { status: 'refused', code }, label);
}

function accepted(result: ReturnType<typeof interpretNarrative>) {
  assert.equal(result.status, 'candidate', JSON.stringify(result));
  if (result.status !== 'candidate') throw new Error('unreachable');
  return result.value;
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

function revokedProxy(): unknown {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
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

// ---------------------------------------------------------------------------------------------
// Positive goldens (A5/A7)
// ---------------------------------------------------------------------------------------------

test('opening: explicit empty lists, fence 0, pinned independent body golden', () => {
  const input = openingInput();
  const p = prep(input);
  const body = accepted(run(input, p, delivery(p, D70, cand()), obs(p, D70)));
  const x = expectedBody(p, { fence: 0, scene: SCENE, A: [], E: [], deliveryId: D70 });
  assert.equal(x.digest, OPENING_BODY_DIGEST); // independent construction reproduces the pinned vector
  assert.deepEqual(body, x.value);
  assert.equal(body.commitment.digest, OPENING_BODY_DIGEST);
  assert.equal(body.commitment.canonical, x.canonical);
  // no result/seal/eligibility identity
  assert.deepEqual(Object.keys(body).sort(), [
    'commitment', 'deliveryId', 'evidence', 'fence', 'grants', 'inputDigest', 'prepareDigest',
    'reservedSceneId', 'scene', 'scope', 'selectedArtifacts', 'stageId', 'view',
  ]);
  // exact value object shape for the public result
  const result = run(input, p, delivery(p, D70, cand()), obs(p, D70));
  assert.deepEqual(Object.keys(result).sort(), ['status', 'value']);
});

test('continuation: selected candidate with provenance, pinned independent body golden', () => {
  const input = continuationInput();
  const p = prep(input);
  const a = art(41); // [stage, uuid(41), uuid(42)]
  const c = cand(MARKET_SCENE, [['s1', 'supports']], ['a1']);
  const o = obs(p, D73, { stage: stageOf(1, [row(a)]), artifactAliases: [aliasRow(1, a)] });
  const body = accepted(run(input, p, delivery(p, D73, c), o));
  const x = expectedBody(p, { fence: 1, scene: MARKET_SCENE, A: [a], E: [WORLD_E()], deliveryId: D73 });
  assert.equal(x.digest, CONTINUATION_BODY_DIGEST);
  assert.deepEqual(body, x.value);
  assert.equal(body.commitment.digest, CONTINUATION_BODY_DIGEST);
});

test('optional description is null in the tuple only; scene keeps it omitted or present as given', () => {
  const input = openingInput();
  const p = prep(input);
  const scene = structuredClone(SCENE) as Record<string, unknown>;
  (scene['choices'] as Record<string, unknown>[])[0]!['description'] = 'A short stroll.';
  const body = accepted(run(input, p, delivery(p, D70, cand(scene)), obs(p, D70)));
  const x = expectedBody(p, { fence: 0, scene, A: [], E: [], deliveryId: D70 });
  assert.deepEqual(body, x.value);
  assert.ok(x.canonical.includes('["stay","Stay by the water","Remain on the quay.",null]'));
  assert.ok(!('description' in (body.scene.choices[1] as object)));
});

test('selected artifacts sort by ASCII artifact UUID, not selection order; evidence keeps candidate order', () => {
  const input = continuationInput();
  const p = prep(input);
  const lateText = 'The ferry leaves at dawn.';
  const late = projection(21, lateText);
  const hi = art(52);
  const lo = art(41);
  const rows = [row(hi), row(lo)]; // active order is irrelevant
  const aliases = [aliasRow(1, hi), aliasRow(2, lo)];
  const c = cand(MARKET_SCENE, [['s2', 'inspiration'], ['s1', 'supports']], ['a1', 'a2']);
  const o = obs(p, D71, {
    laterSources: [lateRow('s2', late)],
    stage: stageOf(2, rows),
    artifactAliases: aliases,
  });
  // provenance only requires the world E; s2 evidence precedes it in body order
  const body = accepted(run(input, p, delivery(p, D71, c), o));
  const x = expectedBody(p, {
    fence: 2,
    scene: MARKET_SCENE,
    A: [lo, hi],
    E: [expectE(21, lateText, 'inspiration'), WORLD_E()],
    deliveryId: D71,
  });
  assert.deepEqual(body, x.value);
});

test('deterministic replay; different deliveryId changes the body for the same scene', () => {
  const input = openingInput();
  const p = prep(input);
  const first = run(input, p, delivery(p, D70, cand()), obs(p, D70));
  const again = run(input, p, delivery(p, D70, cand()), obs(p, D70));
  assert.deepEqual(first, again);
  const other = accepted(run(input, p, delivery(p, D72, cand()), obs(p, D72)));
  const base = accepted(first);
  assert.notEqual(other.commitment.digest, base.commitment.digest);
  assert.notEqual(other.commitment.canonical, base.commitment.canonical);
  assert.equal(other.commitment.digest, expectedBody(p, { fence: 0, scene: SCENE, A: [], E: [], deliveryId: D72 }).digest);
  assert.deepEqual(other.scene, base.scene);
});

test('detachment: mutating a returned value does not affect later calls or caller input', () => {
  const input = continuationInput();
  const p = prep(input);
  const a = art(41);
  const c = cand(MARKET_SCENE, [['s1', 'supports']], ['a1']);
  const d = delivery(p, D73, c);
  const o = obs(p, D73, { stage: stageOf(1, [row(a)]), artifactAliases: [aliasRow(1, a)] });
  const first = accepted(run(input, p, d, o));
  const golden = structuredClone(first);
  // mutate every nested part
  const loose = first as unknown as {
    scope: string[];
    view: string[][];
    grants: unknown[][];
    scene: { title: string; paragraphs: string[]; choices: { label: string }[] };
    selectedArtifacts: string[][];
    evidence: unknown[][];
    commitment: { canonical: string; digest: string };
  };
  loose.scope[0] = 'x';
  loose.view[0]![0] = 'x';
  loose.grants[0]![0] = 'x';
  loose.scene.title = 'x';
  loose.scene.paragraphs.push('x');
  loose.scene.choices[0]!.label = 'x';
  loose.selectedArtifacts[0]![1] = 'x';
  loose.evidence[0]![1] = 'x';
  loose.commitment.canonical = 'x';
  loose.commitment.digest = 'x';
  // later calls are unaffected and independent of caller input mutation
  const second = accepted(run(input, p, d, o));
  assert.deepEqual(second, golden);
  assert.notEqual(second.scene, first.scene);
  assert.notEqual(second.selectedArtifacts[0], first.selectedArtifacts[0]);
  (c.scene['paragraphs'] as string[])[0] = 'mutated after call';
  (a as string[])[1] = 'mutated after call';
  assert.deepEqual(second, golden);
  assert.equal(second.commitment.digest, CONTINUATION_BODY_DIGEST);
  // a fresh preparation is unaffected as well
  assert.equal(prep(continuationInput()).digest, p.digest);
});

// ---------------------------------------------------------------------------------------------
// Same preparation, distinct delivery histories: correct pairs map, crossed pairs refuse
// ---------------------------------------------------------------------------------------------

test('same prep, same stage/fence, different valid a1 mappings: correct pairs map own A; crossed refuse', () => {
  const input = continuationInput();
  const p = prep(input);
  const ax = art(41);
  const ay = art(61);
  const c = cand(MARKET_SCENE, [['s1', 'supports']], ['a1']);
  const rows = [row(ax), row(ay)];
  const dX = delivery(p, D71, c);
  const dY = delivery(p, D72, c);
  const oX = obs(p, D71, { stage: stageOf(1, rows), artifactAliases: [aliasRow(1, ax)] });
  const oY = obs(p, D72, { stage: stageOf(1, rows), artifactAliases: [aliasRow(1, ay)] });
  const bx = accepted(run(input, p, dX, oX));
  const by = accepted(run(input, p, dY, oY));
  assert.deepEqual(bx.selectedArtifacts, [ax]);
  assert.deepEqual(by.selectedArtifacts, [ay]);
  assert.notEqual(bx.commitment.digest, by.commitment.digest);
  assert.equal(bx.commitment.digest, expectedBody(p, { fence: 1, scene: MARKET_SCENE, A: [ax], E: [WORLD_E()], deliveryId: D71 }).digest);
  assert.equal(by.commitment.digest, expectedBody(p, { fence: 1, scene: MARKET_SCENE, A: [ay], E: [WORLD_E()], deliveryId: D72 }).digest);
  refused(run(input, p, dX, oY), 'delivery-mismatch', 'artifact crossed one way');
  refused(run(input, p, dY, oX), 'delivery-mismatch', 'artifact crossed the other way');
  // same delivery ID but an alias that does not map to the active A of its own history refuses
  const oStale = obs(p, D71, { stage: stageOf(1, [row(ay)]), artifactAliases: [aliasRow(1, ax)] });
  refused(run(input, p, dX, oStale), 'selection-mismatch');
});

test('same prep, different late source histories: correct pairs map intended E; crossed refuse', () => {
  const input = continuationInput();
  const p = prep(input);
  const textA = 'The ferry leaves at dusk.';
  const textB = 'The ferry leaves at dawn.';
  const c = cand(MARKET_SCENE, [['s2', 'supports']]);
  const dA = delivery(p, D71, c);
  const dB = delivery(p, D72, c);
  const oA = obs(p, D71, { laterSources: [lateRow('s2', projection(23, textA))] });
  const oB = obs(p, D72, { laterSources: [lateRow('s2', projection(25, textB))] });
  assert.deepEqual(accepted(run(input, p, dA, oA)).evidence, [expectE(23, textA)]);
  assert.deepEqual(accepted(run(input, p, dB, oB)).evidence, [expectE(25, textB)]);
  refused(run(input, p, dA, oB), 'delivery-mismatch');
  refused(run(input, p, dB, oA), 'delivery-mismatch');
  assert.notEqual(
    accepted(run(input, p, dA, oA)).commitment.digest,
    accepted(run(input, p, dB, oB)).commitment.digest,
  );
});

// ---------------------------------------------------------------------------------------------
// Artifact selection negatives and positives (A7)
// ---------------------------------------------------------------------------------------------

/** Continuation fixture with one selected a1; `build` customizes stage/aliases/candidate. */
function artifactCase(build: {
  stage?: Record<string, unknown>;
  aliases?: unknown[];
  candidate?: Cand;
  input?: Input;
  later?: unknown[];
}) {
  const input = build.input ?? continuationInput();
  const p = prep(input);
  const a = art(41);
  const c = build.candidate ?? cand(MARKET_SCENE, [['s1', 'supports']], ['a1']);
  const o = obs(p, D73, {
    stage: build.stage ?? stageOf(1, [row(a)]),
    artifactAliases: build.aliases ?? [aliasRow(1, a)],
    laterSources: build.later ?? [],
  });
  return run(input, p, delivery(p, D73, c), o);
}

test('control for the negatives below: the base artifact case is accepted', () => {
  assert.equal(artifactCase({}).status, 'candidate');
});

test('explicit empty selection needs a valid open, no-pending stage; positive fence needs a capability', () => {
  // opening has no mutation capability: fence 0, nothing selected is valid
  const open = openingInput();
  const po = prep(open);
  assert.equal(run(open, po, delivery(po, D70, cand()), obs(po, D70)).status, 'candidate');
  // positive fence with no selected mutation capability -> refused even when selecting nothing
  refused(run(open, po, delivery(po, D70, cand()), obs(po, D70, { stage: stageOf(1) })), 'selection-mismatch');
  // continuation (create-candidate selected): positive fence with no rows or selection is valid
  const cont = continuationInput();
  const pc = prep(cont);
  assert.equal(run(cont, pc, delivery(pc, D73, cand()), obs(pc, D73, { stage: stageOf(1) })).status, 'candidate');
  // invalid stage with an empty selection still refuses
  const bad: Record<string, unknown>[] = [
    stageOf(0, [], { pending: true }),
    stageOf(0, [], { state: 'sealed' }),
    stageOf(0, [], { state: 'adopted' }),
    stageOf(0, [], { state: 'abandoned' }),
    stageOf(0, [], { stageId: uuid(77) }),
  ];
  for (const stage of bad) {
    refused(run(open, po, delivery(po, D70, cand()), obs(po, D70, { stage })), 'selection-mismatch', JSON.stringify(stage));
  }
  // outer observation stage binding is a delivery fault, not a selection fault
  refused(run(open, po, delivery(po, D70, cand()), obs(po, D70, { stageId: uuid(77) })), 'delivery-mismatch');
});

test('zero fence with active rows or alias rows -> selection-mismatch', () => {
  const a = art(41);
  refused(artifactCase({ stage: stageOf(0, [row(a)]), aliases: [], candidate: cand(MARKET_SCENE) }), 'selection-mismatch');
  refused(artifactCase({ stage: stageOf(0, []), aliases: [aliasRow(1, a)], candidate: cand(MARKET_SCENE) }), 'selection-mismatch');
  refused(artifactCase({ stage: stageOf(0, [row(a)]) }), 'selection-mismatch');
});

test('positive fence without an eligible mutation capability; candidate without create/revise capability', () => {
  const a = art(41);
  // opening input: library.read only
  refused(artifactCase({ input: openingInput(), stage: stageOf(1, [row(a)]), candidate: cand(MARKET_SCENE) }), 'selection-mismatch');
  // scratch capability alone is a mutation capability but cannot produce a selected candidate
  const scratch = descriptor('workbench.create-scratch', 'create_scratch', 'Draft privately.');
  const input = withFields(continuationInput(), { eligibleDescriptors: [scratch, capRead()] });
  const scratchRef = (scratch as unknown[]).slice(0, 5) as Row;
  assert.equal(
    artifactCase({ input, stage: stageOf(1, []), aliases: [], candidate: cand(MARKET_SCENE) }).status,
    'candidate',
  );
  refused(
    artifactCase({ input, stage: stageOf(1, [row(a)]), aliases: [aliasRow(1, a, scratchRef)] }),
    'selection-mismatch',
  );
});

test('stale, superseded and repeated aliases', () => {
  const oldA: Row = [STAGE, uuid(41), uuid(42)];
  const newA: Row = [STAGE, uuid(41), uuid(43)];
  const stage = stageOf(2, [row(newA)]);
  // alias a1 observed the old version, which is no longer the active version
  refused(artifactCase({ stage, aliases: [aliasRow(1, oldA)] }), 'selection-mismatch');
  // history may keep the old alias; the current version is selectable through its own alias
  const history = [aliasRow(1, oldA), aliasRow(2, newA)];
  const ok = accepted(artifactCase({ stage, aliases: history, candidate: cand(MARKET_SCENE, [['s1', 'supports']], ['a2']) }));
  assert.deepEqual(ok.selectedArtifacts, [newA]);
  refused(artifactCase({ stage, aliases: history, candidate: cand(MARKET_SCENE, [['s1', 'supports']], ['a1']) }), 'selection-mismatch');
  // an A is never given a second alias; aliases must be consecutive a1..
  refused(artifactCase({ stage, aliases: [aliasRow(1, newA), aliasRow(2, newA)] }), 'selection-mismatch');
  refused(artifactCase({ aliases: [aliasRow(2, art(41))] }), 'selection-mismatch');
  refused(artifactCase({ aliases: [aliasRow(1, art(41)), aliasRow(3, art(51))] }), 'selection-mismatch');
  // selected alias unknown
  refused(artifactCase({ candidate: cand(MARKET_SCENE, [['s1', 'supports']], ['a2']) }), 'selection-mismatch');
  // discarded: alias observed but no active row
  refused(artifactCase({ stage: stageOf(1, []) }), 'selection-mismatch');
});

test('alias descriptor must be selected and alias-eligible', () => {
  const a = art(41);
  const unselected = ['workbench.inspect', 1, h(19), 'workbench_inspect', sha('Guidance for workbench.inspect.')];
  refused(artifactCase({ aliases: [aliasRow(1, a, unselected)] }), 'selection-mismatch');
  refused(artifactCase({ aliases: [aliasRow(1, a, readRef())] }), 'selection-mismatch'); // selected but not alias-eligible
  const wrongRevision = [...createRef()];
  wrongRevision[1] = 2;
  refused(artifactCase({ aliases: [aliasRow(1, a, wrongRevision)] }), 'selection-mismatch');
});

test('scratch rows are never selectable; candidate rows must be well-formed ordinary stories', () => {
  const a = art(41);
  const scratch = row(a, { 1: 'scratch', 2: 'none', 3: null, 4: null, 6: null, 7: null, 8: [] });
  refused(artifactCase({ stage: stageOf(1, [scratch]) }), 'selection-mismatch');
  // an unselected valid scratch row beside a selected candidate does not block the selection
  const b = art(51);
  const spare = row(b, { 1: 'scratch', 2: 'none', 3: null, 4: null, 6: null, 7: null, 8: [] });
  assert.equal(artifactCase({ stage: stageOf(1, [row(a), spare]) }).status, 'candidate');
  // scratch rows with candidate-only data are invalid even when unselected
  for (const bad of [
    row(b, { 1: 'scratch', 2: 'none', 3: null, 4: null, 6: null, 7: null }), // provenance on scratch
    row(b, { 1: 'scratch', 2: 'story', 3: null, 4: null, 6: null, 7: null, 8: [] }),
    row(b, { 1: 'scratch', 2: 'none', 3: 'notes/x.md', 4: null, 6: null, 7: null, 8: [] }),
    row(b, { 1: 'scratch', 2: 'none', 3: null, 4: uuid(90), 6: null, 7: null, 8: [] }),
    row(b, { 1: 'scratch', 2: 'none', 3: null, 4: null, 6: 'lore', 7: null, 8: [] }),
    row(b, { 1: 'scratch', 2: 'none', 3: null, 4: null, 6: null, 7: 'canon', 8: [] }),
  ]) {
    refused(artifactCase({ stage: stageOf(1, [row(a), bad]) }), 'selection-mismatch');
  }
  // candidate with targetClass none or a null path
  refused(artifactCase({ stage: stageOf(1, [row(a, { 2: 'none' })]) }), 'selection-mismatch');
  refused(artifactCase({ stage: stageOf(1, [row(a, { 3: null })]) }), 'selection-mismatch');
});

test('reserved, malformed and non-Markdown target paths refuse (selected or not)', () => {
  const a = art(41);
  const bad = [
    `scenes/${uuid(11)}.json`,
    `scenes/${uuid(11)}.md`,
    'system/opening.md',
    'STORY_PROMPT.md',
    'STORYTELLER_PROFILE.md',
    'START.md',
    'world/a.md',
    'rules/a.md',
    'notes/a.json',
    'manifest.json',
    'notes/a',
    '',
    '/notes/a.md',
    'notes/a.md/',
    'notes//a.md',
    './a.md',
    '../a.md',
    'notes/../a.md',
    'notes\\a.md',
    'notes/a\u0000.md',
    'notes/a\u0001.md',
    'notes/a\u0085.md',
    'notes/é.md', // not NFC
    `${'a/'.repeat(16)}b.md`, // 17 segments
    `${'a'.repeat(318)}.md`, // 321 bytes
    `${'é'.repeat(160)}.md`, // 323 bytes
  ];
  for (const path of bad) {
    refused(artifactCase({ stage: stageOf(1, [row(a, { 3: path })]) }), 'selection-mismatch', JSON.stringify(path));
  }
  const good = [
    'notes/a.md',
    'a.md',
    'START.md.md',
    'scenes.md',
    'Notes/START.md',
    `${'a/'.repeat(15)}b.md`, // 16 segments
    `${'a'.repeat(317)}.md`, // 320 bytes
    'notes/é.md', // NFC
    'notes/a b.md',
  ];
  for (const path of good) {
    assert.equal(artifactCase({ stage: stageOf(1, [row(a, { 3: path })]) }).status, 'candidate', JSON.stringify(path));
  }
});

test('role and authority: only ordinary D02 combinations', () => {
  const a = art(41);
  const ok: [string, string][] = [
    ['lore', 'canon'],
    ['lore', 'attributed'],
    ['identity', 'canon'],
    ['relationship', 'canon'],
    ['narrative-thread', 'canon'],
    ['private-possibility', 'noncanonical'],
  ];
  for (const [role, authority] of ok) {
    assert.equal(artifactCase({ stage: stageOf(1, [row(a, { 6: role, 7: authority })]) }).status, 'candidate', `${role}/${authority}`);
  }
  const bad: [unknown, unknown][] = [
    ['identity', 'attributed'],
    ['lore', 'noncanonical'],
    ['lore', 'source'],
    ['private-possibility', 'canon'],
    ['world-reference', 'source'],
    ['rule-reference', 'source'],
    ['premise', 'source'],
    ['creative-guidance', 'source'],
    ['orientation', 'source'],
    ['source-passage', 'canon'],
    [null, null],
    ['lore', null],
    [null, 'canon'],
  ];
  for (const [role, authority] of bad) {
    refused(artifactCase({ stage: stageOf(1, [row(a, { 6: role, 7: authority })]) }), 'selection-mismatch', `${String(role)}/${String(authority)}`);
  }
});

test('provenance: required, exact, evidence-backed; reserved scene tag only for the reserved scene', () => {
  const a = art(41);
  const scene: unknown = ['reserved-scene.v1', RESERVED];
  // missing provenance
  refused(artifactCase({ stage: stageOf(1, [row(a, { 8: [] })]) }), 'selection-mismatch');
  // E not among the candidate's resolved evidence (candidate cites nothing)
  refused(artifactCase({ candidate: cand(MARKET_SCENE, [], ['a1']) }), 'selection-mismatch');
  // reserved scene alone needs no evidence and is never evidence
  const sceneOnly = accepted(artifactCase({ stage: stageOf(1, [row(a, { 8: [scene] })]), candidate: cand(MARKET_SCENE, [], ['a1']) }));
  assert.deepEqual(sceneOnly.evidence, []);
  assert.deepEqual(sceneOnly.selectedArtifacts, [a]);
  // E with the wrong relation / consultation / slice / view does not match resolved evidence
  const wrongRelation = WORLD_E();
  wrongRelation[1] = 'inspiration';
  const wrongSlice = WORLD_E();
  wrongSlice[6] = h(9);
  const wrongConsult = WORLD_E();
  wrongConsult[5] = uuid(29);
  const foreignView = WORLD_E();
  foreignView[0] = [[[uuid(99), uuid(5), h(5), 'library.root.v1'], [uuid(6), h(6)]], uuid(7), uuid(120)];
  for (const e of [wrongRelation, wrongSlice, wrongConsult, foreignView]) {
    refused(artifactCase({ stage: stageOf(1, [row(a, { 8: [e, scene] })]) }), 'selection-mismatch', JSON.stringify(e));
  }
  // wrong reserved scene, even on an unselected row
  const foreignScene: unknown = ['reserved-scene.v1', uuid(98)];
  refused(artifactCase({ stage: stageOf(1, [row(a, { 8: [foreignScene] })]) }), 'selection-mismatch');
  refused(artifactCase({ stage: stageOf(1, [row(a), row(art(51), { 8: [foreignScene] })]) }), 'selection-mismatch');
  // duplicate provenance tuple
  refused(artifactCase({ stage: stageOf(1, [row(a, { 8: [WORLD_E(), WORLD_E()] })]) }), 'selection-mismatch');
  // the provenance of another alias's artifact never substitutes
  const b = art(51);
  refused(
    artifactCase({
      stage: stageOf(1, [row(a, { 8: [] }), row(b)]),
      aliases: [aliasRow(1, a), aliasRow(2, b)],
    }),
    'selection-mismatch',
  );
  // provenance evidence may be in the evidence list but the candidate may cite more entries
  const late = lateRow('s2', projection(21, 'The ferry leaves at dawn.'));
  const more = accepted(
    artifactCase({ later: [late], candidate: cand(MARKET_SCENE, [['s2', 'inspiration'], ['s1', 'supports']], ['a1']) }),
  );
  assert.equal(more.evidence.length, 2);
});

test('foreign stage, duplicate artifact/version/target, bounds', () => {
  const a = art(41);
  const foreign: Row = [uuid(77), uuid(41), uuid(42)];
  refused(artifactCase({ stage: stageOf(1, [row(foreign)]), aliases: [aliasRow(1, foreign)] }), 'selection-mismatch');
  refused(artifactCase({ stage: stageOf(1, [row(a), row(foreign, { 3: 'notes/other.md' })]) }), 'selection-mismatch');
  refused(artifactCase({ aliases: [aliasRow(1, foreign)] }), 'selection-mismatch'); // foreign alias history row
  refused(artifactCase({ stage: stageOf(0, [], { stageId: uuid(77) }), aliases: [] }), 'selection-mismatch');
  // same artifact ID, different version IDs
  refused(artifactCase({ stage: stageOf(1, [row(a), row([STAGE, uuid(41), uuid(43)], { 3: 'notes/b.md' })]) }), 'selection-mismatch');
  // same version ID, different artifact IDs
  refused(artifactCase({ stage: stageOf(1, [row(a), row([STAGE, uuid(51), uuid(42)], { 3: 'notes/b.md' })]) }), 'selection-mismatch');
  // same target path (selected or not)
  refused(artifactCase({ stage: stageOf(1, [row(a), row(art(51), { 3: row(a)[3] })]) }), 'selection-mismatch');
  // 16 rows are accepted, 17 are over the cap
  const rows16 = Array.from({ length: 16 }, (_, i) => row(art(100 + 2 * i)));
  assert.equal(artifactCase({ stage: stageOf(1, [row(a), ...rows16.slice(1)]) }).status, 'candidate');
  refused(artifactCase({ stage: stageOf(1, [row(a), ...rows16]) }), 'limit-exceeded');
  // 33 provenance entries, 33 alias rows
  const prov = Array.from({ length: 33 }, (_, i) => ['reserved-scene.v1', uuid(200 + i)]);
  refused(artifactCase({ stage: stageOf(1, [row(a, { 8: prov })]) }), 'limit-exceeded');
  const aliases33 = Array.from({ length: 33 }, (_, i) => aliasRow(i + 1, art(300 + 2 * i)));
  refused(artifactCase({ aliases: aliases33 }), 'limit-exceeded');
  // fence shape: negative and unsafe
  refused(artifactCase({ stage: stageOf(-1, [row(a)]) }), 'selection-mismatch');
  refused(artifactCase({ stage: stageOf(2 ** 53, [row(a)]) }), 'selection-mismatch');
});

// ---------------------------------------------------------------------------------------------
// Public I0-I6 ordering, sanitized refusals and zero deep access
// ---------------------------------------------------------------------------------------------

test('I0: original input faults refuse with their own code before any later argument is read', () => {
  const counted = counter();
  const hostileDelivery = getterObject(counted);
  const hostileObs = getterObject(counted);
  const junk = { canonical: 'x', digest: h(1) };
  refused(interpretNarrative(null, junk, hostileDelivery, hostileObs), 'invalid-capture');
  const input = openingInput();
  refused(interpretNarrative(without(input, 'orientation'), junk, hostileDelivery, hostileObs), 'missing-material');
  refused(
    interpretNarrative(withFields(input, { releasePin: ['offscreen.storyteller', 1, h(1)] }), junk, hostileDelivery, hostileObs),
    'unknown-release',
  );
  refused(interpretNarrative(stressInput(true), junk, hostileDelivery, hostileObs), 'limit-exceeded');
  refused(
    interpretNarrative(withFields(input, { projections: [projection(21, 'a'.repeat(513 * K))] }), junk, hostileDelivery, hostileObs),
    'limit-exceeded',
  );
  assert.equal(counted.count, 0);
});

test('I1: commitment bytes or digest wrong, size, shape -> delivery-mismatch; wins over everything later', () => {
  const input = openingInput();
  const p = prep(input);
  const d = delivery(p, D70, cand());
  const o = obs(p, D70);
  refused(run(input, p, d, o, { ...commit(p), canonical: `${p.canonical} ` }), 'delivery-mismatch');
  refused(run(input, p, d, o, { ...commit(p), digest: h(2) }), 'delivery-mismatch');
  refused(run(input, p, d, o, { canonical: `${p.canonical} `, digest: sha(`${p.canonical} `) }), 'delivery-mismatch');
  refused(run(input, p, d, o, { canonical: 'x'.repeat(2 * K * K), digest: p.digest }), 'delivery-mismatch');
  refused(run(input, p, d, o, null), 'delivery-mismatch');
  const counted = counter();
  refused(
    run(input, p, delivery(p, D72, getterObject(counted)), obs(p, D70, { stage: getterObject(counted) }), { ...commit(p), digest: h(2) }),
    'delivery-mismatch',
  );
  assert.equal(counted.count, 0);
});

test('I1: crossed IDs, wrong digests and outer shells -> delivery-mismatch with zero deep access', () => {
  const input = openingInput();
  const p = prep(input);
  const counted = counter();
  const hostileCandidate = { get scene() { counted.count += 1; return {}; } };
  const hostileObs = {
    stage: trapProxy(counted, []),
    laterSources: [accessorArray(counted, [1])],
    scope: getterObject(counted),
  };
  refused(run(input, p, delivery(p, D72, hostileCandidate), obs(p, D70, hostileObs)), 'delivery-mismatch');
  refused(run(input, p, delivery(p, D70, hostileCandidate), obs(p, D72, hostileObs)), 'delivery-mismatch');
  refused(run(input, p, { ...delivery(p, D70, hostileCandidate), prepareDigest: h(3) }, obs(p, D70, hostileObs)), 'delivery-mismatch');
  refused(run(input, p, delivery(p, D70, cand()), obs(p, D70, { prepareDigest: h(3) })), 'delivery-mismatch');
  // outer accessor on candidate or stage; proxy and revoked-proxy envelopes
  refused(run(input, p, topLevelGetter(delivery(p, D70, cand()), 'candidate', counted), obs(p, D70)), 'delivery-mismatch');
  refused(run(input, p, delivery(p, D70, cand()), topLevelGetter(obs(p, D70), 'stage', counted)), 'delivery-mismatch');
  refused(run(input, p, revokedProxy(), obs(p, D70)), 'delivery-mismatch');
  refused(run(input, p, delivery(p, D70, cand()), revokedProxy()), 'delivery-mismatch');
  refused(run(input, p, trapProxy(counted, []), obs(p, D70)), 'delivery-mismatch');
  // missing delivery ID
  const noId = delivery(p, D70, cand());
  delete noId['deliveryId'];
  refused(run(input, p, noId, obs(p, D70)), 'delivery-mismatch');
  // completed without or non-success with candidate
  const noCandidate = delivery(p, D70, cand());
  delete noCandidate['candidate'];
  refused(run(input, p, noCandidate, obs(p, D70)), 'delivery-mismatch');
  refused(run(input, p, { ...delivery(p, D70, cand()), status: 'denied' }, obs(p, D70)), 'delivery-mismatch');
  assert.equal(counted.count, 0);
});

test('non-success: matched denied/failed/limit-reached/uncertain -> non-success even with malformed deep data', () => {
  const input = openingInput();
  const p = prep(input);
  const counted = counter();
  const hostile = obs(p, D70, {
    stage: getterObject(counted),
    laterSources: trapProxy(counted, []),
    artifactAliases: accessorArray(counted, [1]),
    scope: 5,
  });
  for (const status of ['denied', 'failed', 'limit-reached', 'uncertain']) {
    refused(run(input, p, delivery(p, D70, undefined, status), hostile), 'non-success', status);
    // missing ID on a non-success is a delivery fault, not non-success
    const missing = delivery(p, D70, undefined, status);
    delete missing['deliveryId'];
    refused(run(input, p, missing, hostile), 'delivery-mismatch', status);
    refused(run(input, p, delivery(p, D72, undefined, status), hostile), 'delivery-mismatch', status);
  }
  // a missing observation key is an outer fault even for non-success
  const partial = obs(p, D70);
  delete partial['stage'];
  refused(run(input, p, delivery(p, D70, undefined, 'denied'), partial), 'delivery-mismatch');
  assert.equal(counted.count, 0);
});

test('I2: malformed or oversize candidate refuses before observations are examined', () => {
  const input = openingInput();
  const p = prep(input);
  const counted = counter();
  const badObs = obs(p, D70, { laterSources: getterObject(counted), stage: getterObject(counted), artifactAliases: 'x' });
  // strict shape faults
  refused(run(input, p, delivery(p, D70, { ...cand(), evidence: undefined }), badObs), 'malformed-proposal');
  refused(run(input, p, delivery(p, D70, { ...cand(), extra: 1 }), badObs), 'malformed-proposal');
  refused(run(input, p, delivery(p, D70, null), badObs), 'malformed-proposal');
  refused(run(input, p, delivery(p, D70, 'x'), badObs), 'malformed-proposal');
  refused(run(input, p, delivery(p, D70, cand({ ...SCENE, choices: [SCENE.choices[0], SCENE.choices[0]] })), badObs), 'malformed-proposal');
  // hostile raw candidates
  const hostile: unknown[] = [
    getterObject(counted),
    { ...cand(), scene: accessorArray(counted, [1]) },
    { ...cand(), evidence: trapProxy(counted, []) },
    revokedProxy(),
    { ...cand(), selectedCandidates: [getterObject(counted)] },
  ];
  for (const candidate of hostile) refused(run(input, p, delivery(p, D70, candidate), badObs), 'malformed-proposal');
  // raw over 20 KiB, valid in every typed bound
  const big = cand({ ...SCENE, paragraphs: Array.from({ length: 12 }, () => 'p'.repeat(2048)) });
  refused(run(input, p, delivery(p, D70, big), badObs), 'limit-exceeded');
  // good candidate, bad evidence (alias s9) and bad stage -> evidence-mismatch (stage never read)
  refused(run(input, p, delivery(p, D70, cand(SCENE, [['s9', 'supports']])), badObs), 'evidence-mismatch');
  assert.equal(counted.count, 0);
});

test('I3-I5 ordering: outer binding, evidence, then stage and aliases', () => {
  const input = continuationInput();
  const p = prep(input);
  const counted = counter();
  const goodLater = [lateRow('s2', projection(21, 'The ferry leaves at dawn.'))];
  const badHash = (() => {
    const row2 = projection(21, 'The ferry leaves at dawn.');
    (row2[1] as unknown[])[6] = h(9);
    return lateRow('s2', row2);
  })();
  const evidenceDelivery = delivery(p, D73, cand(MARKET_SCENE, [['s2', 'supports']]));
  const plain = delivery(p, D73, cand(MARKET_SCENE));

  // bad slice hash + malformed stage -> evidence-mismatch, stage never captured
  refused(run(input, p, plain, obs(p, D73, { laterSources: [badHash], stage: getterObject(counted) })), 'evidence-mismatch');
  refused(run(input, p, plain, obs(p, D73, { laterSources: [badHash], stage: { ...stageOf(), state: 'bogus' } })), 'evidence-mismatch');
  // unresolved evidence + malformed stage and aliases -> evidence-mismatch
  refused(
    run(input, p, delivery(p, D73, cand(MARKET_SCENE, [['s9', 'supports']])), obs(p, D73, { laterSources: goodLater, stage: 5, artifactAliases: 5 })),
    'evidence-mismatch',
  );
  // lateSources nested getter / trap proxy -> evidence-mismatch
  refused(run(input, p, plain, obs(p, D73, { laterSources: [getterObject(counted)] })), 'evidence-mismatch');
  refused(run(input, p, plain, obs(p, D73, { laterSources: [lateRow('s2', getterObject(counted) as never)] })), 'evidence-mismatch');
  refused(run(input, p, plain, obs(p, D73, { laterSources: trapProxy(counted, []) })), 'evidence-mismatch');
  // valid evidence + malformed stage or aliases -> selection-mismatch
  const malformedStages: unknown[] = [
    { ...stageOf(), state: 'bogus' },
    { ...stageOf(), extra: 1 },
    'x',
    getterObject(counted),
  ];
  for (const stage of malformedStages) {
    refused(run(input, p, evidenceDelivery, obs(p, D73, { laterSources: goodLater, stage })), 'selection-mismatch');
  }
  for (const artifactAliases of ['x', [['a1']], [accessorArray(counted, [1])], trapProxy(counted, [])]) {
    refused(run(input, p, evidenceDelivery, obs(p, D73, { laterSources: goodLater, artifactAliases })), 'selection-mismatch');
  }
  // valid evidence, foreign nested stage ID with otherwise valid stage -> selection-mismatch
  refused(run(input, p, evidenceDelivery, obs(p, D73, { laterSources: goodLater, stage: stageOf(0, [], { stageId: uuid(77) }) })), 'selection-mismatch');
  // bad outer binding + bad stage -> delivery-mismatch
  refused(run(input, p, evidenceDelivery, obs(p, D73, { stageId: uuid(77), laterSources: [badHash], stage: 'x' })), 'delivery-mismatch');
  refused(run(input, p, delivery(p, D72, plain['candidate']), obs(p, D73, { laterSources: [badHash], stage: 'x' })), 'delivery-mismatch');
  // matched completed + malformed candidate + bad later source and stage -> malformed-proposal
  refused(
    run(input, p, delivery(p, D73, { ...cand(), evidence: undefined }), obs(p, D73, { laterSources: [badHash], stage: 'x' })),
    'malformed-proposal',
  );
  assert.equal(counted.count, 0);
});

test('I3-I5 raw and aggregate caps -> limit-exceeded; evidence mismatch still wins', () => {
  const input = continuationInput();
  const p = prep(input);
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => lateRow(`s${i + 2}`, projection(200 + i, 'a'.repeat(4096))));
  const plain = delivery(p, D73, cand(MARKET_SCENE));
  // control: 10 rows are within both caps
  assert.equal(run(input, p, plain, obs(p, D73, { laterSources: rows(10) })).status, 'candidate');
  // canonical aggregate over 64 KiB while raw is under 128 KiB
  refused(run(input, p, plain, obs(p, D73, { laterSources: rows(15) })), 'limit-exceeded');
  // raw observation overflow in the stage after valid evidence
  const hugeStage = stageOf(1, [row(art(41), { 3: 'p'.repeat(130 * K) })]);
  refused(run(input, p, plain, obs(p, D73, { stage: hugeStage })), 'limit-exceeded');
  refused(run(input, p, plain, obs(p, D73, { laterSources: rows(20), stage: stageOf(1, [row(art(41), { 3: 'p'.repeat(40 * K) })]) })), 'limit-exceeded');
  // oversize raw outer field
  refused(run(input, p, plain, obs(p, D73, { scope: ['x'.repeat(200 * K), uuid(1), uuid(2), uuid(3)] })), 'limit-exceeded');
  // evidence mismatch wins over a later raw overflow
  refused(
    run(input, p, delivery(p, D73, cand(MARKET_SCENE, [['s9', 'supports']])), obs(p, D73, { laterSources: rows(2), stage: hugeStage })),
    'evidence-mismatch',
  );
});

test('refusals never return a candidate, body or private text', () => {
  const input = continuationInput();
  const p = prep(input);
  const a = art(41);
  const results = [
    artifactCase({ stage: stageOf(1, [row(a)]), aliases: [] }),
    artifactCase({ stage: stageOf(0, [], { pending: true }), aliases: [] }),
    run(input, p, delivery(p, D73, undefined, 'failed'), obs(p, D73)),
    run(input, p, delivery(p, D72, cand()), obs(p, D73)),
    interpretNarrative(undefined, undefined, undefined, undefined),
  ];
  for (const result of results) {
    assert.equal(result.status, 'refused');
    assert.deepEqual(Object.keys(result).sort(), ['code', 'status']);
    assert.ok(!JSON.stringify(result).includes('notes/'));
  }
});
