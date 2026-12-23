import { writerRoutesSchema } from '../../src/schemas/writer-routes.schema.js';

export const unitPrices = {
  inputMicrousdPerMillionTokens: '150000',
  outputMicrousdPerMillionTokens: '600000',
  cachedInputMicrousdPerMillionTokens: '75000',
};
export const route = {
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  endpoint: 'https://scripted.invalid/api/v1',
  supplier: 'openrouter',
  unitPrices,
  maxOutputTokensPerStep: 1000,
  capMicrousd: { opening: '1000', continuation: '500' },
};
export const routes = writerRoutesSchema.parse({
  scripted: route,
  live: { ...route, maxInputTokensPerStep: 4000 },
});

export const invoker = {
  prepareWire: () => Promise.reject(new Error('no model is called here')),
  invoke: () => Promise.reject(new Error('no model is called here')),
};
