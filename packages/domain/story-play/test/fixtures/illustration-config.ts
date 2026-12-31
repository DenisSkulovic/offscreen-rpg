// A real Story Play configuration over a scripted database, with the development illustration
// generator (quote 40000 microusd) or without illustrations (the release deployment).
import { ParticipantService } from '../../src/story/participant.service.js';
import { openAccounts } from './open-accounts.js';
import { StorySettingRepository } from '../../src/story/story-setting.repository.js';
import type { Db } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import { createModelExecutionServices } from '@offscreen/model-execution';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { createStoryServices } from '@offscreen/stories';
import { composeStoryPlayConfig } from '../../src/story-play-config.module.js';
import { SpendingService } from '../../src/spending/spending.service.js';
import { StoryAccessService } from '../../src/story/story-access.service.js';
import type { IllustrationStart } from '../../src/story/story-host.types.js';
import { writerRoutesSchema } from '../../src/schemas/writer-routes.schema.js';
import { NOW, storyUsage } from './illustration-fixtures.js';

export const QUOTE = '40000';

/** A host's logger that nobody reads. */
export const quietLogger = {
  warn: () => undefined,
  error: () => undefined,
};

export const routes = writerRoutesSchema.parse({
  scripted: {
    providerId: 'scripted',
    modelId: 'scripted/model',
    endpoint: 'https://scripted.invalid/api/v1/chat/completions',
    supplier: 'scripted',
    unitPrices: {
      inputMicrousdPerMillionTokens: '150000',
      outputMicrousdPerMillionTokens: '600000',
    },
    maxOutputTokensPerStep: 1000,
    capMicrousd: { setup: '1000', opening: '1000', continuation: '500' },
  },
});

export function configOver(
  db: Db,
  options: {
    deployment?: 'development' | 'release';
    start?: (job: IllustrationStart) => Promise<void>;
    notify?: (storyId: string) => void | Promise<void>;
    usage?: ReturnType<typeof storyUsage>;
    routes?: typeof routes;
    cacheBuiltinStorytellers?: boolean;
    logger?: Pick<Logger, 'warn' | 'error'>;
  } = {},
) {
  const storage = new MemoryObjectStorage();
  const usage = options.usage ?? storyUsage();
  const composed = composeStoryPlayConfig({
    db,
    closures: openAccounts,
    routes: options.routes ?? routes,
    deployment: options.deployment ?? 'development',
    logger: options.logger ?? quietLogger,
    cacheBuiltinStorytellers: options.cacheBuiltinStorytellers ?? true,
    startAttempt: () => Promise.resolve(),
    notify: options.notify ?? (() => undefined),
    illustrations: {
      storage,
      startIllustration: options.start ?? (() => Promise.resolve()),
    },
    clock: () => NOW,
  });
  return { config: { ...composed, usage: usage.services }, storage, usage };
}

/** The package's Spending over a configuration, with its real model records and story lock. */
export function spendingOver(
  { db, usage, clock }: ReturnType<typeof configOver>['config'],
  serviceClass: typeof SpendingService = SpendingService,
) {
  const { stories, members, captures, receipts } = createStoryServices();
  return new serviceClass(
    db,
    usage,
    createModelExecutionServices({
      db,
      usage,
      clock,
      logger: quietLogger,
    }),
    new StoryAccessService(
      db,
      stories,
      new ParticipantService(members, openAccounts),
      captures,
      receipts,
      new StorySettingRepository(),
    ),
  );
}
