import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  commandQuoteResponseSchema,
  decisionRequestSchema,
  launchQuoteResponseSchema,
  launchRequestSchema,
  openingStartRequestSchema,
  problemSchema,
  retryRequestSchema,
} from '../../../src/legacy/schemas/index.js';

const id = '00000000-0000-4000-8000-000000000001';
const at = '2026-12-07T10:00:00.000Z';
const quote = {
  quoteToken: 'token',
  phaseCaps: { continuation: '10' },
  total: '10',
  expiresAt: at,
};
function broad() {
  return {
    characters: 'broad',
    places: 'broad',
    groups: 'broad',
    worldElements: 'broad',
    history: 'broad',
  };
}
const selection = {
  kind: 'custom',
  premise: 'a\u0000b',
  profilePin: { profileId: id, revisionId: id },
  references: [],
  creativeSettings: {
    overrides: {},
    invention: broad(),
    inventionPreset: 'open-world',
    inventionCeiling: broad(),
  },
  inspect: false,
};

test('quote responses parse, and the selection is echoed whole', () => {
  const launch = launchQuoteResponseSchema.parse({
    launchId: id,
    ...quote,
    effectiveSelection: selection,
  });
  assert.deepEqual(launch.effectiveSelection, selection);
  assert.deepEqual(
    launchRequestSchema.parse({
      selection: launch.effectiveSelection,
      quoteToken: launch.quoteToken,
    }),
    { selection, quoteToken: 'token', openingPolicy: 'continue' },
  );
  commandQuoteResponseSchema.parse({ commandKey: id, ...quote });
});

test('command bodies take no path id and no consent field', () => {
  const bodies = [
    [launchRequestSchema, { selection }, 'launchId'],
    [
      decisionRequestSchema,
      { expectedPublicationId: id, optionOrdinal: 0 },
      'operationId',
    ],
    [openingStartRequestSchema, { expectedFoundationId: id }, 'storyId'],
    [retryRequestSchema, { expectedAttemptId: id }, 'operationId'],
  ] as const;
  for (const [schema, tuple, pathId] of bodies) {
    const body = { quoteToken: 'token', ...tuple };
    assert.ok(schema.safeParse(body).success);
    for (const extra of [{ [pathId]: id }, { consent: true }]) {
      assert.ok(!schema.safeParse({ ...body, ...extra }).success);
    }
  }
});

test('certainAfter accompanies only launch_unknown', () => {
  const problem = { type: 'about:blank', title: 'Not Found', status: 404 };
  const unknown = { ...problem, code: 'launch_unknown', certainAfter: at };
  assert.equal(problemSchema.parse(unknown).certainAfter, at);
  assert.ok(
    problemSchema.safeParse({ ...problem, code: 'launch_not_admitted' })
      .success,
  );
  assert.ok(
    !problemSchema.safeParse({ ...unknown, code: 'not_available' }).success,
  );
});
