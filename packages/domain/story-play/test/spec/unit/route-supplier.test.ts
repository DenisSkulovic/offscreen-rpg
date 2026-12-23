// Specification: a writer route names its billing supplier (SP-202), and the Worker refuses a mode whose route
// supplier differs from its transport's (SP-203).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  checkTransportSuppliers,
  usageRouteOf,
} from '../../../src/schemas/writer-route.rules.js';
import { writerRoutesSchema } from '../../../src/schemas/writer-routes.schema.js';

const route = (over: Record<string, unknown> = {}) => ({
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  endpoint: 'https://openrouter.invalid/api/v1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '150000',
    outputMicrousdPerMillionTokens: '600000',
  },
  maxOutputTokensPerStep: 1000,
  capMicrousd: { opening: '1000', continuation: '500' },
  ...over,
});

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

it('SP-202: one function derives the Usage route (llm, supplier, model) and the host (the route provider)', () => {
  const { live } = writerRoutesSchema.parse({
    live: route({ supplier: 'openrouter' }),
  });
  assert.ok(live);
  const derived = usageRouteOf(live);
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
