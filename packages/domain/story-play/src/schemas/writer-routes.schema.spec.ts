// Specification: what the writer routes of a deployment must hold (SP-341): a mode, each route the settings
// of its model as Models checks them (MOD-142, MOD-179), and the caps of a step.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { writerRoutesSchema } from './writer-routes.schema.js';
import { route } from '../../test/fixtures/writer-route.js';

const accepts = (routes: unknown) =>
  writerRoutesSchema.safeParse(routes).success;
const acceptsBoth = (over: Record<string, unknown>) =>
  [
    { live: route(over) },
    { scripted: route(over) },
    { scripted: route(), live: route(over) },
  ].map((routes) => accepts(routes));
const NONE = [false, false, false];
const ALL = [true, true, true];

it('SP-341 routes with no mode are refused, and one mode is enough', () => {
  assert.equal(accepts({}), false);
  assert.deepEqual(acceptsBoth({}), ALL);
});

it('SP-341 SP-374 a cap that is missing or not a whole number of at most 19 digits is refused', () => {
  const cap = { setup: '2000', opening: '1000', continuation: '500' };
  for (const name of ['setup', 'opening', 'continuation']) {
    for (const value of [undefined, '', '1'.repeat(20), '1.5', '-1', 1000]) {
      assert.deepEqual(
        acceptsBoth({ capMicrousd: { ...cap, [name]: value } }),
        NONE,
        `${name}: ${String(value)}`,
      );
    }
    assert.deepEqual(
      acceptsBoth({ capMicrousd: { ...cap, [name]: '9'.repeat(19) } }),
      ALL,
    );
  }
  assert.deepEqual(acceptsBoth({ capMicrousd: undefined }), NONE);
});

it('MOD-179 MOD-142 a writer route, live or scripted, is held to the settings of a model', () => {
  assert.deepEqual(acceptsBoth({ supplier: undefined }), NONE);
  assert.deepEqual(
    acceptsBoth({ endpoint: 'ftp://openrouter.invalid/chat/completions' }),
    NONE,
  );
});

it('SP-341 a route is read in the flat form that the setting has', () => {
  const given = { live: route({ maxInputTokensPerStep: 4000 }) };
  assert.deepEqual(writerRoutesSchema.parse(given), given);
});

it('SP-341 a description cap may be absent, and a given one is a whole number of at most 19 digits', () => {
  const cap = { setup: '2000', opening: '1000', continuation: '500' };
  for (const value of ['', '1'.repeat(20), '1.5', '-1', 1000]) {
    assert.deepEqual(
      acceptsBoth({ capMicrousd: { ...cap, illustration: value } }),
      NONE,
      String(value),
    );
  }
  const given = { live: route({ capMicrousd: { ...cap, illustration: '7' } }) };
  assert.deepEqual(writerRoutesSchema.parse(given), given);
});
