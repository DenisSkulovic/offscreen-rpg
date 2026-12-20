// Specification: a writer route names its billing supplier (SP-202), and the Worker refuses a mode whose route
// supplier differs from its transport's (SP-203). Expected failures until the Usage metering consumers are built
// (USG-D02-03).
//
// PROVISIONAL names, not built: `usageRouteOf` (SP-202: one function from a route to its Usage route and its
// execution host) and `checkTransportSuppliers` (SP-203: the start-up check the Worker's composition calls), both
// assumed in `src/schemas/writer-routes.ts`; the route field `supplier`. Construction may rename or move them and
// keeps the asserted outcomes. Both are loaded dynamically so the file compiles before they exist.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { writerRoutesSchema } from '../../../src/schemas/writer-routes.js';

interface Provisional {
  /** Returns `{ usageRoute: { source, provider, item }, host }` once built. */
  usageRouteOf?: (route: unknown) => unknown;
  checkTransportSuppliers?: (
    routes: unknown,
    transports: Record<string, { readonly supplier: string }>,
  ) => void;
}
// Looks the provisional functions up by name, so the file compiles before they exist.
const loadRoutes = async (): Promise<Provisional> => {
  const found: object = await import('../../../src/schemas/writer-routes.js');
  const usageRouteOf: unknown = Reflect.get(found, 'usageRouteOf');
  const checkTransportSuppliers: unknown = Reflect.get(
    found,
    'checkTransportSuppliers',
  );
  return {
    ...(typeof usageRouteOf === 'function'
      ? {
          usageRouteOf: (route: unknown): unknown =>
            Reflect.apply(usageRouteOf, undefined, [route]) as unknown,
        }
      : {}),
    ...(typeof checkTransportSuppliers === 'function'
      ? {
          checkTransportSuppliers: (routes: unknown, transports: unknown) => {
            Reflect.apply(checkTransportSuppliers, undefined, [
              routes,
              transports,
            ]);
          },
        }
      : {}),
  };
};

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

it(
  'SP-202: a route without a supplier does not parse, with one it keeps it',
  { todo: 'not built: Usage metering consumers (USG-D02-03)' },
  () => {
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
  },
);

it(
  'SP-202: one function derives the Usage route (llm, supplier, model) and the host (the route provider)',
  { todo: 'not built: Usage metering consumers (USG-D02-03)' },
  async () => {
    const { usageRouteOf } = await loadRoutes();
    assert.equal(typeof usageRouteOf, 'function', 'the derivation is built');
    const derived = usageRouteOf?.(route({ supplier: 'openrouter' }));
    assert.deepEqual(derived, {
      usageRoute: {
        source: 'llm',
        provider: 'openrouter',
        item: 'openai/gpt-4o-mini',
      },
      host: 'openai',
    });
  },
);

it(
  'SP-203: the start-up check refuses a mode whose route supplier differs from its transport, and accepts agreement',
  { todo: 'not built: Usage metering consumers (USG-D02-03)' },
  async () => {
    const { checkTransportSuppliers } = await loadRoutes();
    assert.equal(
      typeof checkTransportSuppliers,
      'function',
      'the check is built',
    );
    const agreeing = {
      live: route({ supplier: 'openrouter' }),
      scripted: route({ supplier: 'scripted' }),
    };
    const transports = {
      live: { supplier: 'openrouter' },
      scripted: { supplier: 'scripted' },
    };
    assert.doesNotThrow(() => checkTransportSuppliers?.(agreeing, transports));
    // A scripted route claiming the live supplier, with both processes agreeing on the wrong configuration.
    assert.throws(() =>
      checkTransportSuppliers?.(
        { scripted: route({ supplier: 'openrouter' }) },
        transports,
      ),
    );
    assert.throws(() =>
      checkTransportSuppliers?.(
        { live: route({ supplier: 'scripted' }) },
        transports,
      ),
    );
  },
);
