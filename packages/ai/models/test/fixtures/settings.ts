import type { ModelSettings } from '../../src/schemas/model-settings.schema.js';

/** A live model's settings: 3 micro-USD for an input token and 15 for an output token. */
export const SETTINGS: ModelSettings = {
  supplier: 'openrouter',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  endpoint: 'https://provider.invalid/api/v1/chat/completions',
  unitPrices: {
    inputMicrousdPerMillionTokens: '3000000',
    outputMicrousdPerMillionTokens: '15000000',
  },
  maxOutputTokensPerStep: 333,
};
