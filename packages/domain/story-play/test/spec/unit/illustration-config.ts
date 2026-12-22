// A real Story Play configuration over a scripted database, with the development illustration
// generator (quote 40000 microusd) or without illustrations (the release deployment).
import type { Db } from '@offscreen/db';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { composeStoryPlayConfig } from '../../../src/compose.js';
import type { IllustrationJob } from '../../../src/story-play-config.types.js';
import { writerRoutesSchema } from '../../../src/schemas/writer-routes.js';
import { NOW, storyUsage } from './illustration-fixtures.js';

export const QUOTE = '40000';

export const routes = writerRoutesSchema.parse({
  scripted: {
    providerId: 'scripted',
    modelId: 'scripted/model',
    endpoint: 'https://scripted.invalid/api/v1',
    supplier: 'scripted',
    unitPrices: {
      inputMicrousdPerMillionTokens: '150000',
      outputMicrousdPerMillionTokens: '600000',
    },
    maxOutputTokensPerStep: 1000,
    capMicrousd: { opening: '1000', continuation: '500' },
  },
});

export function configOver(
  db: Db,
  options: {
    deployment?: 'development' | 'release';
    start?: (job: IllustrationJob) => Promise<void>;
    notify?: (storyId: string) => void | Promise<void>;
    usage?: ReturnType<typeof storyUsage>;
    routes?: typeof routes;
  } = {},
) {
  const storage = new MemoryObjectStorage();
  const usage = options.usage ?? storyUsage();
  const composed = composeStoryPlayConfig({
    db,
    routes: options.routes ?? routes,
    deployment: options.deployment ?? 'development',
    startAttempt: () => Promise.resolve(),
    notify: options.notify ?? (() => undefined),
    illustrations: {
      storage,
      startIllustration: options.start ?? (() => Promise.resolve()),
    },
    clock: () => NOW,
  });
  return { config: { ...composed, usage: usage.operations }, storage, usage };
}
