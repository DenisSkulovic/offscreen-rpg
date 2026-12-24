// Specification: a writer route names its billing supplier (SP-202), and the Worker refuses a mode whose route
// supplier differs from its transport's (SP-203).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { checkTransportSuppliers, toUsageRoute } from './writer-route.rules.js';
import { writerRoutesSchema } from './writer-routes.schema.js';
import { route } from '../../test/fixtures/writer-route.js';

it('SP-202: one function derives the Usage route (llm, supplier, model) and the host (the route provider)', () => {
  const { live } = writerRoutesSchema.parse({
    live: route({ supplier: 'openrouter' }),
  });
  assert.ok(live);
  const derived = toUsageRoute(live);
  assert.deepEqual(derived, {
    usageRoute: {
      source: 'llm',
      provider: 'openrouter',
      item: 'openai/gpt-4o-mini',
    },
    host: 'openai',
  });
});

it('SP-203: the start-up check refuses a mode whose route supplier differs from its transport, and accepts agreement', () => {
  const agreeing = {
    live: route({ supplier: 'openrouter' }),
    scripted: route({ supplier: 'scripted' }),
  };
  const transports = {
    live: { supplier: 'openrouter' },
    scripted: { supplier: 'scripted' },
  };
  const routes = (input: Record<string, unknown>) =>
    writerRoutesSchema.parse(input);
  assert.doesNotThrow(() => {
    checkTransportSuppliers(routes(agreeing), transports);
  });
  // A scripted route claiming the live supplier, with both processes agreeing on the wrong configuration.
  assert.throws(() => {
    checkTransportSuppliers(
      routes({ scripted: route({ supplier: 'openrouter' }) }),
      transports,
    );
  });
  assert.throws(() => {
    checkTransportSuppliers(
      routes({ live: route({ supplier: 'scripted' }) }),
      transports,
    );
  });
});
