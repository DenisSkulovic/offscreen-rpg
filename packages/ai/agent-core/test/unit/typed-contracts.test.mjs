import assert from 'node:assert/strict';
import test from 'node:test';
import {
  E1_RECIPE_REGISTRY,
  admitTypedMission,
  typedMissionWorkflowId,
  utf8ByteLength,
} from '../../dist/missions/typed-contracts.js';
import { typedPrepareStep } from '../../dist/loop/generate-typed.js';
import { validateReadToolInput } from '../../dist/tools/typed-read.js';

const WIRE_DIRECT_INSTRUCTIONS =
  'Return one JSON object with the answer field. Do not call tools.';
const WIRE_READ_INSTRUCTIONS =
  'Call read_source exactly once. Use its result to return one JSON object with the answer field.';

const FIXTURE_MODEL_ID = 'openrouter:gpt-4o-mini-openai-e1';
const missionId = '11111111-1111-4111-8111-111111111111';
const workflowId = typedMissionWorkflowId(missionId);

function registryInstructions(recipeId) {
  return E1_RECIPE_REGISTRY.recipes.find((recipe) => recipe.id === recipeId).instructions;
}

function typedMission(recipeId, overrides = {}) {
  return {
    version: 1,
    missionId,
    recipeId,
    input: 'What is the fixture answer?',
    ...overrides,
  };
}

function directBindings(overrides = {}) {
  return {
    recipeId: 'direct.v1',
    modelId: FIXTURE_MODEL_ID,
    instructions: registryInstructions('direct.v1'),
    ...overrides,
  };
}

function readBindings(overrides = {}) {
  return {
    recipeId: 'read-then-result.v1',
    modelId: FIXTURE_MODEL_ID,
    instructions: registryInstructions('read-then-result.v1'),
    dispatchRead: () => 'fixture text',
    ...overrides,
  };
}

test('registry retains WIRE §2.1 instruction strings', () => {
  assert.equal(registryInstructions('direct.v1'), WIRE_DIRECT_INSTRUCTIONS);
  assert.equal(registryInstructions('read-then-result.v1'), WIRE_READ_INSTRUCTIONS);
});

test('admits valid direct and read missions with frozen registry instructions', () => {
  for (const [raw, bindings] of [
    [typedMission('direct.v1'), directBindings()],
    [typedMission('read-then-result.v1'), readBindings()],
  ]) {
    const result = admitTypedMission(raw, workflowId, bindings);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.instructions, registryInstructions(raw.recipeId));
    assert.equal(result.bindings.instructions, registryInstructions(raw.recipeId));
  }
});

test('refuses admission before dispatch for invalid identity, shape, recipe, and instructions', () => {
  const workflowIdFor = typedMissionWorkflowId;
  const cases = [
    [typedMission('direct.v1', { version: 2 }), directBindings(), workflowId, 'invalid-mission'],
    [typedMission('direct.v1', { extra: true }), directBindings(), workflowId, 'invalid-mission'],
    [typedMission('nope.v1'), directBindings({ recipeId: 'nope.v1' }), workflowId, 'invalid-mission'],
    [typedMission('direct.v1', { input: '   ' }), directBindings(), workflowId, 'invalid-mission'],
    [
      typedMission('direct.v1'),
      directBindings({ instructions: 'Do something else.' }),
      workflowId,
      'instruction-mismatch',
    ],
    [typedMission('direct.v1'), directBindings(), 'other-workflow', 'workflow-id-mismatch'],
    [
      typedMission('read-then-result.v1'),
      readBindings(),
      workflowIdFor('22222222-2222-4222-8222-222222222222'),
      'workflow-id-mismatch',
    ],
    [
      typedMission('direct.v1'),
      { ...directBindings(), dispatchRead: () => '' },
      workflowId,
      'invalid-binding',
    ],
  ];
  for (const [raw, bindings, actualWorkflowId, code] of cases) {
    assert.equal(
      admitTypedMission(raw, actualWorkflowId, bindings).code,
      code,
      code,
    );
  }
});

test('utf8ByteLength counts scalar widths and rejects lone surrogates', () => {
  assert.equal(utf8ByteLength('a'), 1);
  assert.equal(utf8ByteLength('\u00e9'), 2);
  assert.equal(utf8ByteLength('\u20ac'), 3);
  assert.equal(utf8ByteLength('\u{1F600}'), 4);
  assert.equal(utf8ByteLength('\uD800'), false);
  assert.equal(utf8ByteLength('\uDFFF'), false);
  assert.equal(utf8ByteLength('a\uD800'), false);
});

test('validateReadToolInput enforces id and serialized arg byte limits', () => {
  const ok = validateReadToolInput({ id: 'fixture-a' });
  assert.equal(ok.ok, true);

  const id257 = 'a'.repeat(257);
  assert.equal(validateReadToolInput({ id: id257 }).code, 'invalid-tool-input');

  const idNullPadding = '\u0000'.repeat(256);
  assert.equal(utf8ByteLength(idNullPadding), 256);
  assert.equal(validateReadToolInput({ id: idNullPadding }).code, 'invalid-tool-input');
});

test('validateReadToolInput refuses a second-shape invalid id', () => {
  assert.equal(validateReadToolInput({ id: 42 }).code, 'invalid-tool-input');
  assert.equal(validateReadToolInput({ path: 'x' }).code, 'invalid-tool-input');
  assert.equal(validateReadToolInput({ id: 'ok', extra: 1 }).code, 'invalid-tool-input');
});

test('typedPrepareStep is deterministic per recipe phase', () => {
  assert.deepEqual(typedPrepareStep('direct.v1', 0), {
    activeTools: [],
    toolChoice: 'none',
  });
  assert.equal(typedPrepareStep('direct.v1', 1), undefined);

  assert.deepEqual(typedPrepareStep('read-then-result.v1', 0), {
    activeTools: ['read_source'],
    toolChoice: { type: 'tool', toolName: 'read_source' },
  });
  assert.deepEqual(typedPrepareStep('read-then-result.v1', 1), {
    activeTools: [],
    toolChoice: 'none',
  });
  assert.equal(typedPrepareStep('read-then-result.v1', 2), undefined);
});