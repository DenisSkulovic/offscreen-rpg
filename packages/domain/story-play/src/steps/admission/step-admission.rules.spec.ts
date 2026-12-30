// Specification: what opening a step and admitting its attempt ask and answer (SP-21 to SP-23, SP-31,
// SP-36, SP-40, SP-41, SP-44, SP-120, SP-122, SP-142, SP-200, SP-202). The queries, locks and
// writes are proved in the integration suites.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  admissionRefusal,
  deriveModes,
  derivePolicy,
  inspectionRefusal,
  modeRefusal,
  toUsageAllocation,
} from './step-admission.rules.js';
import { routes } from '../../../test/fixtures/illustration-config.js';
import { serverOf } from '../../../test/fixtures/illustration-fixtures.js';
import { admissionOver } from '../../../test/fixtures/admission-over.js';

const step = { kind: 'continuation', mode: 'scripted' } as const;

it('SP-142 a start asking for inspection is refused outside development', () => {
  const refused = { refused: 'inspection_unavailable' };
  assert.deepEqual(inspectionRefusal({ deployment: 'release' }, true), refused);
  assert.equal(
    inspectionRefusal({ deployment: 'development' }, true),
    undefined,
  );
  assert.equal(inspectionRefusal({ deployment: 'release' }, false), undefined);
});

it('SP-122 the modes a deployment offers are those it has a route for', () => {
  assert.deepEqual(deriveModes(routes), ['scripted']);
  assert.deepEqual(deriveModes({}), []);
  assert.equal(derivePolicy({}).opening.live.cap, '0');
});

it('SP-374 a setup, an opening and a continuation each have the cap of their route and work limits', () => {
  const { scripted } = routes;
  assert.ok(scripted);
  const capMicrousd = { setup: '3', opening: '2', continuation: '1' };
  const policy = derivePolicy({ scripted: { ...scripted, capMicrousd } });
  const kinds = ['setup', 'opening', 'continuation'] as const;
  assert.deepEqual(
    kinds.map((kind) => policy[kind].scripted.cap),
    ['3', '2', '1'],
  );
  for (const kind of kinds) {
    assert.ok(policy[kind].scripted.toolCalls > 0);
  }
});

it('SP-122, SP-36: a mode not configured is not offered, and a configured one is admitted', () => {
  const { settings } = admissionOver(serverOf({}).db);
  const refused = { refused: 'mode_unavailable' };
  assert.equal(modeRefusal(settings, 'scripted'), undefined);
  assert.deepEqual(modeRefusal({ ...settings, modes: [] }, 'live'), refused);
  assert.deepEqual(
    modeRefusal({ ...settings, modes: [] }, 'scripted'),
    refused,
  );
  assert.equal(admissionRefusal(settings, step), undefined);
});

it('SP-122 a release refuses the scripted mode even where it is configured, and offers live', () => {
  const release = {
    modes: ['live', 'scripted'],
    deployment: 'release',
  } as const;
  assert.deepEqual(modeRefusal(release, 'scripted'), {
    refused: 'mode_unavailable',
  });
  assert.equal(modeRefusal(release, 'live'), undefined);
});

it('SP-122 SP-142 an opening refused for several reasons names the mode, then inspection', () => {
  const { settings: config } = admissionOver(serverOf({}).db);
  const asked = {
    kind: 'opening',
    mode: 'live',
    inspect: true,
  } as const;
  const release = { ...config, deployment: 'release' } as const;
  for (const [settings, refused] of [
    [{ ...release, modes: [] }, 'mode_unavailable'],
    [{ ...release, modes: ['live'] }, 'inspection_unavailable'],
  ] as const) {
    assert.equal(admissionRefusal(settings, asked)?.refused, refused);
  }
});

it('SP-202 a step’s cap is set aside for the one route that Models names for its mode’s model', () => {
  assert.deepEqual(toUsageAllocation(routes, 'scripted', 500n), {
    source: 'llm',
    provider: 'scripted',
    item: 'scripted/model',
    maxMicrousd: 500n,
  });
});

it('SP-202 an attempt in a mode with no writer route is a defect, never a refusal', () => {
  assert.throws(
    () => toUsageAllocation({}, 'live', 1n),
    /no live writer route/,
  );
});
