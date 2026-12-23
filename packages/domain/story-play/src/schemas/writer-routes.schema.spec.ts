// Specification: a writer route names its billing supplier (SP-202), and the Worker refuses a mode whose route
// supplier differs from its transport's (SP-203).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { writerRoutesSchema } from './writer-routes.schema.js';
import { route } from '../../test/fixtures/writer-route.js';

it('SP-202: a route without a supplier does not parse, with one it keeps it', () => {
  const live = writerRoutesSchema.safeParse({ live: route() }).success;
  const scripted = writerRoutesSchema.safeParse({
    scripted: route(),
  }).success;
  assert.deepEqual(
    { live, scripted },
    { live: false, scripted: false },
    'a live or scripted route without a supplier is refused',
  );
  const parsed = writerRoutesSchema.parse({
    live: route({ supplier: 'openrouter' }),
    scripted: route({ supplier: 'scripted' }),
  });
  assert.equal(Reflect.get(parsed.live ?? {}, 'supplier'), 'openrouter');
  assert.equal(Reflect.get(parsed.scripted ?? {}, 'supplier'), 'scripted');
});
