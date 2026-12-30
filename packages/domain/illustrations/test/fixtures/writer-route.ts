/** A writer route of a mode, with a price for its model and whatever caps a case gives. */
export const route = (over: Record<string, unknown> = {}) => ({
  supplier: 'scripted',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  endpoint: 'https://openrouter.invalid/api/v1/chat/completions',
  unitPrices: {
    inputMicrousdPerMillionTokens: '150000',
    outputMicrousdPerMillionTokens: '600000',
  },
  maxOutputTokensPerStep: 1000,
  capMicrousd: { setup: '1000', opening: '1000', continuation: '500' },
  ...over,
});
