import { readStorytellerWorkerOptions } from '@offscreen/story-engine/storyteller';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { readWorkerConfig } from './config';
import { startRuntime } from '../runtime';
import { runRelayWithCustody } from './relay-custody';
import {
  classifyRuntimeError,
  writeRuntimeLog,
} from '@offscreen/runtime-logging';
import { OutboxRelayError } from '../outbox/relay';
import {
  createDocumentStoreFromEnv,
  S3DocumentStore,
} from '@offscreen/documents';
async function main() {
  const database = createDatabase(readDatabaseConfig(process.env), () =>
    writeRuntimeLog({
      level: 'error',
      event: 'worker.database.background_error',
      message: 'Worker database connection failed outside a request.',
      service: 'worker',
    }),
  );
  await runRelayWithCustody({
    database,
    start: async () => {
      await database.checkConnection();
      const documentStore = createDocumentStoreFromEnv(process.env);
      if (documentStore instanceof S3DocumentStore) {
        await documentStore.requireBucket();
      }
      return startRuntime(
        database,
        readWorkerConfig(process.env),
        (error) =>
          writeRuntimeLog({
            level: 'warn',
            event: 'worker.outbox.delivery_retry',
            message: 'Outbox notice was retained for retry.',
            service: 'worker',
            errorKind: classifyRuntimeError(error),
            ...(error instanceof OutboxRelayError
              ? {
                  correlation: {
                    noticeId: error.noticeId,
                    operationId: error.operationId,
                    topic: error.topic,
                  },
                }
              : {}),
          }),
        {
          ...readStorytellerWorkerOptions(process.env),
          ...(documentStore ? { documentStore } : {}),
        },
      );
    },
    registerStop: (requestStop) => {
      process.on('SIGINT', requestStop);
      process.on('SIGTERM', requestStop);
      return () => {
        process.removeListener('SIGINT', requestStop);
        process.removeListener('SIGTERM', requestStop);
      };
    },
    reportCleanup: (resource, error) =>
      writeRuntimeLog({
        level: 'error',
        event: 'worker.runtime.cleanup_failed',
        message: 'Worker cleanup failed.',
        service: 'worker',
        errorKind: classifyRuntimeError(error),
        correlation: { resource },
      }),
  });
}
void main().catch((error) => {
  writeRuntimeLog({
    level: 'error',
    event: 'worker.runtime.unexpected_stop',
    message: 'Worker stopped unexpectedly.',
    service: 'worker',
    errorKind: classifyRuntimeError(error),
  });
  process.exitCode = 1;
});
