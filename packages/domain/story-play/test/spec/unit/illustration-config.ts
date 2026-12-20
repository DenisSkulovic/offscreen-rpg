// A real Story Play configuration over a scripted database, with the development illustration
// generator (quote 40000 microusd) or without illustrations (the release deployment).
import { join } from 'node:path';
import { readStarterRelease } from '@offscreen/content-packages';
import type { Db } from '@offscreen/db';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { composeStoryPlayConfig } from '../../../src/compose.js';
import type { IllustrationJob } from '../../../src/commands/shared.js';
import { writerRoutesSchema } from '../../../src/schemas/writer-routes.js';
import { REPO_ROOT } from '../../fixtures/starter.js';
import { NOW } from './illustration-fixtures.js';

export const QUOTE = '40000';

const routes = writerRoutesSchema.parse({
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

export async function configOver(
  db: Db,
  options: {
    deployment?: 'development' | 'release';
    start?: (job: IllustrationJob) => Promise<void>;
    notify?: (storyId: string) => void | Promise<void>;
  } = {},
) {
  const storage = new MemoryObjectStorage();
  const release = await readStarterRelease(join(REPO_ROOT, 'content/starter'));
  const config = composeStoryPlayConfig({
    db,
    release,
    routes,
    deployment: options.deployment ?? 'development',
    startAttempt: () => Promise.resolve(),
    notify: options.notify ?? (() => undefined),
    illustrations: {
      storage,
      startIllustration: options.start ?? (() => Promise.resolve()),
    },
    clock: () => NOW,
  });
  return { config, storage };
}
