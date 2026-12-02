import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseDecision,
  parseOpening,
  parseRequestTuple,
  requestCanonical,
  requestTuple,
} from '@offscreen/campaign-contracts/narrative-campaign';

const K = 'aaaaaaaa-1111-4111-8111-11111111111a';
const C = '22222222-2222-4222-9222-222222222222';
const S = '3333333a-3333-4333-a333-33333333333a';
const O = '44444444-4444-4444-b444-444444444444';
const H = '5555555a-5555-4555-8555-55555555555a';
const SHA = 'ab'.repeat(32);
const text = 'A\r\nB\u0000 "q" \\ 漢字 \u{1f600}';
// Independent literal canonical JSON of `text` (escapes written by hand).
const textJson = '"A\\r\\nB\\u0000 \\"q\\" \\\\ 漢字 \u{1f600}"';

const prompt = (p, extra = {}) => ({ kind: 'opening.v1', clientOperationId: K, source: { kind: 'prompt', prompt: p }, ...extra });
const prepared = (extra = {}, src = {}) => ({
  kind: 'opening.v1',
  clientOperationId: K,
  source: { kind: 'prepared', presetId: 'preset-1', start: { scopeId: C, documentId: S, revisionId: SHA, generation: 7 }, ...src },
  ...extra,
});
const decision = (extra = {}) => ({ kind: 'decision.v1', clientOperationId: K, campaignId: C, expectedSequence: 3, sceneId: S, offerId: O, choiceId: H, ...extra });

test('opening prompt: escaped/CJK/NUL/CRLF preserved, hints absent', () => {
  const cmd = prompt(text);
  assert.deepStrictEqual(parseOpening(cmd), cmd);
  assert.equal(requestCanonical(cmd), `["narrative.request.v1","opening.v1",["prompt",${textJson}],null]`);
  assert.equal(parseOpening(cmd).source.prompt, text);
});

test('hints absent vs {} vs full are distinct canonical identities', () => {
  const head = '["narrative.request.v1","opening.v1",["prompt","p"],';
  assert.equal(requestCanonical(prompt('p')), `${head}null]`);
  assert.equal(requestCanonical(prompt('p', { hints: {} })), `${head}[null,null]]`);
  assert.equal(requestCanonical(prompt('p', { hints: { worldInvention: 'original' } })), `${head}[null,"original"]]`);
  assert.equal(
    requestCanonical(prompt('p', { hints: { storytellerProfile: 'prof-1', worldInvention: 'source-bound' } })),
    `${head}["prof-1","source-bound"]]`,
  );
  assert.ok(!('hints' in parseOpening(prompt('p'))));
  assert.deepStrictEqual(parseOpening(prompt('p', { hints: {} })).hints, {});
});

test('prepared opening canonical, with and without customPrompt', () => {
  const rev = `["${C}","${S}","${SHA}",7]`;
  assert.equal(requestCanonical(prepared()), `["narrative.request.v1","opening.v1",["prepared","preset-1",${rev},null],null]`);
  assert.equal(
    requestCanonical(prepared({}, { customPrompt: text })),
    `["narrative.request.v1","opening.v1",["prepared","preset-1",${rev},${textJson}],null]`,
  );
});

test('decision canonical and tuple round trip', () => {
  const lit = `["narrative.request.v1","decision.v1","${C}",3,"${S}","${O}","${H}"]`;
  assert.equal(requestCanonical(decision()), lit);
  assert.deepStrictEqual(parseDecision(decision()), decision());
  assert.equal(JSON.stringify(parseRequestTuple(JSON.parse(lit))), lit);
  assert.deepStrictEqual(requestTuple(decision()), JSON.parse(lit));
  const ot = `["narrative.request.v1","opening.v1",["prompt",${textJson}],["prof",null]]`;
  assert.equal(JSON.stringify(parseRequestTuple(JSON.parse(ot))), ot);
});

test('prompt bounds: 24000 accepted, 24001 refused', () => {
  assert.notEqual(parseOpening(prompt('a'.repeat(24000))), null);
  assert.equal(parseOpening(prompt('a'.repeat(24001))), null);
  assert.equal(requestCanonical(prompt('a'.repeat(24001))), null);
});

test('negative opening shapes', () => {
  assert.equal(parseOpening({ ...prompt('p'), extra: 1 }), null);
  assert.equal(parseOpening(prompt('p\ud800')), null);
  assert.equal(parseOpening(prompt('\ud800')), null);
  assert.equal(parseOpening(prompt('  \r\n\t ')), null);
  assert.equal(parseOpening(prompt('')), null);
  assert.equal(parseOpening({ ...prompt('p'), clientOperationId: K.toUpperCase() }), null);
  assert.equal(parseOpening(prompt('p', { hints: { worldInvention: 'other' } })), null);
  assert.equal(parseOpening(prompt('p', { hints: { extra: 1 } })), null);
  assert.equal(parseOpening(prompt('p', { hints: null })), null);
  assert.equal(parseOpening(prepared({}, { start: { scopeId: C, documentId: S, revisionId: SHA.toUpperCase(), generation: 7 } })), null);
  assert.equal(parseOpening(prepared({}, { start: { scopeId: C, documentId: S, revisionId: SHA, generation: -0 } })), null);
  assert.equal(parseOpening(prepared({}, { start: { scopeId: C, documentId: S, revisionId: SHA, generation: 0 } })), null);
  assert.equal(parseOpening(prepared({}, { presetId: 'a\0b' })), null);
  assert.equal(parseOpening('x'), null);
  assert.equal(parseOpening(null), null);
  assert.equal(requestCanonical({ kind: 'other' }), null);
});

test('negative decision shapes', () => {
  assert.equal(parseDecision(decision({ extra: 1 })), null);
  assert.equal(parseDecision(decision({ expectedSequence: -0 })), null);
  assert.equal(parseDecision(decision({ expectedSequence: 0 })), null);
  assert.equal(parseDecision(decision({ expectedSequence: 2049 })), null);
  assert.equal(parseDecision(decision({ expectedSequence: 1.5 })), null);
  assert.notEqual(parseDecision(decision({ expectedSequence: 2048 })), null);
  assert.equal(parseDecision(decision({ choiceId: H.toUpperCase() })), null);
  assert.equal(parseDecision(decision({ sceneId: '3333333a-3333-1333-a333-33333333333a' })), null);
  const { offerId, ...missing } = decision();
  assert.equal(parseDecision(missing), null);
});

test('negative tuples', () => {
  const dt = ['narrative.request.v1', 'decision.v1', C, 3, S, O, H];
  assert.notEqual(parseRequestTuple(dt), null);
  assert.equal(parseRequestTuple([...dt, 'extra']), null);
  assert.equal(parseRequestTuple(dt.slice(0, 6)), null);
  assert.equal(parseRequestTuple(['narrative.request.v2', ...dt.slice(1)]), null);
  assert.equal(parseRequestTuple(['narrative.request.v1', 'decision.v1', C, 2049, S, O, H]), null);
  const ot = ['narrative.request.v1', 'opening.v1', ['prompt', 'p'], null];
  assert.notEqual(parseRequestTuple(ot), null);
  assert.equal(parseRequestTuple([...ot, null]), null);
  assert.equal(parseRequestTuple(['narrative.request.v1', 'opening.v1', ['prompt', 'p', 'x'], null]), null);
  assert.equal(parseRequestTuple(['narrative.request.v1', 'opening.v1', ['prompt', 'p'], [null, null, null]]), null);
  assert.equal(parseRequestTuple(['narrative.request.v1', 'opening.v1', ['prompt', ' '], null]), null);
});
