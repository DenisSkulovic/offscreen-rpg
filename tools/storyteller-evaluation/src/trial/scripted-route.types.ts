import type { WriterRoute } from '@offscreen/story-play/schemas';

/** What the scripted supplier states of every call. */
export const SCRIPTED_MODEL = {
  model: 'evaluation/scripted',
  provider: 'evaluation-provider',
  tokens: { input: 4, output: 3 },
  costUsd: 0.000001,
};

/** The one route of a trial's stories. Its prices and caps are far from ever refusing a call. */
export const SCRIPTED_ROUTE: WriterRoute = {
  supplier: 'scripted',
  providerId: SCRIPTED_MODEL.provider,
  modelId: SCRIPTED_MODEL.model,
  endpoint: 'https://evaluation.invalid/v1/chat/completions',
  unitPrices: {
    inputMicrousdPerMillionTokens: '1',
    outputMicrousdPerMillionTokens: '1',
  },
  maxOutputTokensPerStep: 65_536,
  capMicrousd: {
    setup: '1000000',
    opening: '1000000',
    continuation: '1000000',
  },
};
