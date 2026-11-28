import { z } from 'zod';
import { classifyRuntimeError } from '@offscreen/runtime-logging';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { importRulePackageDirectory } from '@offscreen/content-packages';
import {
  contentHashSchema,
  createDocumentStoreFromEnv,
  rulePackageReferenceSchema,
  S3DocumentStore,
  type DocumentStore,
} from '@offscreen/documents';
import {
  createGameAuthoritySeam,
  createStorytellerPublicationSeam,
  createStorytellerTaskCustodySeam,
} from '../application.js';
import { readGameAuthorityConfig } from '../config.js';
import { startGameAuthorityServer } from '../server.js';
import { startAuthorityWithCustody } from './lifecycle.js';
import {
  createWriterRoundSeam,
  writerRoundCapturePolicyModeForBootstrap,
} from '../writer-round-control-seam.js';
import {
  readWriterRoundBootstrapMode,
  writerRoundModelPolicyForBootstrap,
} from '../writer-round-lab-policy.js';
function log(
  level: 'info' | 'error',
  event: string,
  message: string,
  error?: unknown,
) {
  process.stderr.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      event,
      message,
      service: 'game-authority',
      ...(error === undefined
        ? {}
        : { errorKind: classifyRuntimeError(error) }),
    })}\n`,
  );
}

const executorTokenSchema = z.string().min(16).max(256);
const defaultRuleSourceDirectory = 'content/rules/srd-5.2.1-subset';

function readDistinctExecutorToken(
  env: Record<string, string | undefined>,
  forbidden: readonly string[],
) {
  const parsed = executorTokenSchema.safeParse(
    env.GAME_AUTHORITY_EXECUTOR_TOKEN,
  );
  if (!parsed.success) {
    throw new Error('Invalid GAME_AUTHORITY_EXECUTOR_TOKEN');
  }
  if (forbidden.includes(parsed.data)) {
    throw new Error(
      'GAME_AUTHORITY_EXECUTOR_TOKEN must differ from other Game Authority credentials',
    );
  }
  return parsed.data;
}

async function resolveBootstrapDefaultRules(
  documentStore: DocumentStore | undefined,
  env: NodeJS.ProcessEnv = process.env,
) {
  const pinnedRootHash = env['OFFSCREEN_DEFAULT_RULE_ROOT_HASH']?.trim();
  const ruleSource = env['OFFSCREEN_DEFAULT_RULE_SOURCE']?.trim();

  if (pinnedRootHash) {
    if (ruleSource) {
      throw new Error(
        'OFFSCREEN_DEFAULT_RULE_ROOT_HASH and OFFSCREEN_DEFAULT_RULE_SOURCE cannot both be set',
      );
    }
    if (!documentStore) {
      throw new Error(
        'OFFSCREEN_DEFAULT_RULE_ROOT_HASH requires a configured document store',
      );
    }
    const rootHash = contentHashSchema.parse(pinnedRootHash);
    const manifest = await documentStore.readRulePackageManifest(rootHash);
    return rulePackageReferenceSchema.parse({
      ruleSetId: manifest.ruleSetId,
      rootHash,
      revision: manifest.revision,
      engine: manifest.engine,
    });
  }

  if (!documentStore) {
    return undefined;
  }

  const source = ruleSource ?? defaultRuleSourceDirectory;
  if (!ruleSource) {
    try {
      await access(resolve(source));
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: string }).code === 'ENOENT'
      ) {
        return undefined;
      }
      throw error;
    }
  }

  const imported = await importRulePackageDirectory(
    documentStore,
    resolve(source),
  );
  return rulePackageReferenceSchema.parse({
    ruleSetId: imported.manifest.ruleSetId,
    rootHash: imported.rootHash,
    revision: imported.manifest.revision,
    engine: imported.manifest.engine,
  });
}

async function main() {
  const config = readGameAuthorityConfig(process.env);
  const executorToken = readDistinctExecutorToken(process.env, [
    config.token,
    config.controlToken,
  ]);
  const database = createDatabase(readDatabaseConfig(process.env), (error) => {
    log(
      'error',
      'game-authority.database.background_error',
      'Game Authority database connection failed.',
      error,
    );
  });
  const { stop } = await startAuthorityWithCustody({
    database,
    reportCleanup: (resource, error) => {
      log(
        'error',
        `game-authority.${resource}_cleanup_failed`,
        'Game Authority cleanup failed.',
        error,
      );
    },
    start: async () => {
      const documentStore = createDocumentStoreFromEnv(process.env);
      if (documentStore instanceof S3DocumentStore) {
        await documentStore.requireBucket();
      }
      await database.checkConnection();
      const applicationOptions = documentStore ? { documentStore } : {};
      const defaultRules = await resolveBootstrapDefaultRules(documentStore);
      const seamOptions = {
        ...applicationOptions,
        ...(defaultRules ? { defaultRules } : {}),
      };
      const writerRoundBootstrapMode = readWriterRoundBootstrapMode(
        process.env,
      );
      const writerRounds =
        writerRoundBootstrapMode === 'unavailable' ||
        documentStore === undefined
          ? undefined
          : createWriterRoundSeam(database, documentStore, {
              providerPolicy: writerRoundModelPolicyForBootstrap(
                writerRoundBootstrapMode,
                process.env,
              ),
              capturePolicyMode: writerRoundCapturePolicyModeForBootstrap(
                writerRoundBootstrapMode,
              ),
            });
      return startGameAuthorityServer({
        seam: createGameAuthoritySeam(database, seamOptions),
        custody: createStorytellerTaskCustodySeam(database, applicationOptions),
        publication: createStorytellerPublicationSeam(
          database,
          applicationOptions,
        ),
        ...(writerRounds === undefined ? {} : { writerRounds }),
        ...(documentStore === undefined ? {} : { documentStore }),
        token: config.token,
        executorToken,
        controlToken: config.controlToken,
        timeoutMs: config.timeoutMs,
        host: config.host,
        port: config.port,
      });
    },
  });
  const onSignal = () => {
    void stop()
      .catch((error) => {
        log(
          'error',
          'game-authority.shutdown_failed',
          'Game Authority shutdown failed.',
          error,
        );
        process.exitCode = 1;
      })
      .finally(() => {
        process.off('SIGINT', onSignal);
        process.off('SIGTERM', onSignal);
      });
  };
  try {
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
    log(
      'info',
      'game-authority.listening',
      'Game Authority story seam is listening.',
    );
  } catch (error) {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    try {
      await stop();
    } catch (stopError) {
      log(
        'error',
        'game-authority.shutdown_failed',
        'Game Authority shutdown failed.',
        stopError,
      );
    }
    throw error;
  }
}

void main().catch((error) => {
  log(
    'error',
    'game-authority.startup_failed',
    'Game Authority startup failed.',
    error,
  );
  process.exitCode = 1;
});
