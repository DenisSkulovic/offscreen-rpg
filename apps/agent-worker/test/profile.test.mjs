import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMPLETED_TEXT,
  DEFINITION,
  INSTRUCTIONS,
  MODEL_ID,
  createMission,
  deniedResult,
  parseMission,
  parseResult,
} from '../dist/workloads/storyteller/profile.js';

const ID = '123e4567-e89b-42d3-a456-426614174000';
const good = () => ({
  version: 1,
  missionId: ID,
  definitionId: 'storyteller-developer',
  definitionVersion: 1,
  input: 'hello',
  requestedTools: [],
  maxSteps: 1,
});

test('fixed definition and model', () => {
  assert.deepEqual(DEFINITION, {
    id: 'storyteller-developer',
    version: 1,
    instructions:
      "Respond to the developer's text as a fictional storyteller. Do not invoke tools or claim to change game state.",
    toolNames: [],
  });
  assert.equal(INSTRUCTIONS, DEFINITION.instructions);
  assert.equal(MODEL_ID, 'storyteller-synthetic-v1');
});

test('exact mission is admitted as a fresh copy', () => {
  const raw = good();
  const m = parseMission(raw);
  assert.deepEqual(m, raw);
  assert.notEqual(m, raw);
  assert.notEqual(m.requestedTools, raw.requestedTools);
  assert.deepEqual(createMission(ID, 'hello'), raw);
  assert.equal(parseMission({ ...good(), input: 'x'.repeat(4096) }).input.length, 4096);
});

test('profile negatives', () => {
  const bad = [
    null, 'x', [], Object.create(null),
    { ...good(), maxSteps: 2 },
    { ...good(), maxSteps: 0 },
    { ...good(), extra: 1 },
    { ...good(), missionId: ID.toUpperCase() },
    { ...good(), missionId: '123e4567-e89b-12d3-a456-426614174000' },
    { ...good(), definitionId: 'other' },
    { ...good(), definitionVersion: 2 },
    { ...good(), version: 2 },
    { ...good(), input: '' },
    { ...good(), input: ' \n\t' },
    { ...good(), input: 'x'.repeat(4097) },
    { ...good(), input: 5 },
    { ...good(), requestedTools: ['t'] },
    { ...good(), requestedTools: 'x' },
  ];
  for (const raw of bad) assert.equal(parseMission(raw), null);
  const missing = good();
  delete missing.input;
  assert.equal(parseMission({ ...missing, extra: 1 }), null);
  assert.throws(() => createMission(ID, ''), /invalid-mission/);
  assert.throws(() => createMission('nope', 'hi'), /invalid-mission/);
});

test('result shape validation', () => {
  const ok = { status: 'completed', text: COMPLETED_TEXT, steps: 1, toolCalls: 0 };
  assert.deepEqual(parseResult(ok), ok);
  assert.deepEqual(parseResult(deniedResult('invalid-mission')), {
    status: 'denied', code: 'invalid-mission', steps: 0, toolCalls: 0,
  });
  for (const raw of [
    null,
    { ...ok, text: 'other' },
    { ...ok, steps: 2 },
    { ...ok, toolCalls: 1 },
    { ...ok, extra: 1 },
    { status: 'denied', code: 'x', steps: 1, toolCalls: 0 },
    { status: 'denied', code: 'Bad Code', steps: 0, toolCalls: 0 },
    { status: 'failed', code: 'x', steps: 0, toolCalls: 0 },
  ]) {
    assert.equal(parseResult(raw), null);
  }
});
