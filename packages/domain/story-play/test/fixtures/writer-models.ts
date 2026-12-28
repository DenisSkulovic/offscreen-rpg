import { createModelServices } from '@offscreen/models/execution';
import { writerRoutesSchema } from '../../src/schemas/writer-routes.schema.js';
import { route } from './writer-route.js';

const unitPrices = {
  inputMicrousdPerMillionTokens: '150000',
  outputMicrousdPerMillionTokens: '600000',
  cachedInputMicrousdPerMillionTokens: '75000',
};

/** The two modes differ in everything an attempt takes from its mode's model. */
const scriptedRoute = route({ providerId: 'p', modelId: 'm', unitPrices });
const liveRoute = route({
  supplier: 'openrouter',
  maxOutputTokensPerStep: 2000,
  maxInputTokensPerStep: 4000,
});
export const routes = writerRoutesSchema.parse({
  scripted: scriptedRoute,
  live: liveRoute,
});

export const invoker = {
  prepareWire: () => Promise.reject(new Error('no model is called here')),
  invoke: () => Promise.reject(new Error('no model is called here')),
};

/** What a Worker hands to Story Play: Models' services of each route's model; here no call is made. */
export const models = {
  scripted: {
    ...createModelServices({
      settings: scriptedRoute,
      transport: {
        kind: 'scripted',
        script: () => new Response('unused', { status: 500 }),
      },
    }),
    steps: invoker,
  },
  live: {
    ...createModelServices({
      settings: liveRoute,
      transport: { kind: 'live', apiKey: 'dummy-key' },
    }),
    steps: invoker,
  },
};
