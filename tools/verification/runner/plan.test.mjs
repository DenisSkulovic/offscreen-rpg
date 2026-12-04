import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildVerificationCatalog,
  buildVerificationPlan,
  REPO_ROOT,
} from './catalog.mjs';
import {
  materializeExecutionPlan,
  parseResourceSpec,
  peakResourceBudget,
} from './plan.mjs';

test('materializeExecutionPlan rejects duplicate and unknown section ids', () => {
  const duplicate = materializeExecutionPlan({
    subject: { kind: 'infra', id: 'infra' },
    profile: 'source',
    live: false,
    mode: 'source',
    sections: [
      { id: 'source-suite', tier: 'SOURCE' },
      { id: 'source-suite', tier: 'SOURCE' },
    ],
  });
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.message, /duplicate section IDs/);

  const unknownInfra = materializeExecutionPlan({
    subject: { kind: 'infra', id: 'infra' },
    profile: 'source',
    live: false,
    mode: 'source',
    sections: [{ id: 'nope', tier: 'SOURCE', scenarioIds: ['X'] }],
  });
  assert.equal(unknownInfra.ok, false);
  assert.match(unknownInfra.message, /unknown section id/);

  const unknownPackage = materializeExecutionPlan({
    subject: { kind: 'package', manifestName: '@offscreen/cache' },
    profile: 'standard',
    live: false,
    mode: 'source',
    sections: [{ id: 'redis', tier: 'LIVE', scenarioIds: ['X'] }],
  });
  assert.equal(unknownPackage.ok, false);
  assert.match(unknownPackage.message, /unknown section id/);
});

test('materializeExecutionPlan materializes the active infra source section with its scenarios', () => {
  const planned = buildVerificationPlan({
    subject: buildVerificationCatalog(REPO_ROOT).infra,
    profile: 'source',
    live: false,
  });
  assert.equal(planned.ok, true);
  const materialized = materializeExecutionPlan(planned.plan);
  assert.equal(materialized.ok, true);
  const [section] = materialized.plan.sections;
  assert.equal(section.id, 'source-suite');
  assert.ok(section.scenarioIds.length > 0);
  assert.equal(peakResourceBudget(materialized.plan.sections), 0);
});

test('resource specs are validated generically', () => {
  assert.equal(parseResourceSpec('redis:single').ok, true);
  assert.equal(parseResourceSpec('postgres:single').ok, true);
  assert.equal(parseResourceSpec('redis:bogus').ok, false);
  assert.equal(parseResourceSpec('postgres:bogus').ok, false);
  assert.equal(parseResourceSpec('mongo:single').ok, false);
  assert.equal(parseResourceSpec('redis').ok, false);
});

test('peakResourceBudget counts the largest section resource list', () => {
  assert.equal(
    peakResourceBudget([
      { id: 'a', resources: ['redis:single', 'postgres:single'] },
      { id: 'b', resources: ['redis:single'] },
    ]),
    2,
  );
});

test('materializeExecutionPlan rejects sections without scenario ids', () => {
  const materialized = materializeExecutionPlan({
    subject: { kind: 'infra', id: 'infra' },
    profile: 'diagnostic',
    live: false,
    mode: 'source',
    sections: [{ id: 'diagnostic-suite', tier: 'FIXTURE', scenarioIds: [] }],
  });
  assert.equal(materialized.ok, false);
  assert.match(materialized.message, /no scenario IDs/);
});
