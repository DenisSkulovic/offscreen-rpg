// What the built Worker sends to a collector. Needs TEMPORAL_CLI (absolute path) and
// DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { grpcReceiver } from '@offscreen/observability/testing';
import { onTestFinished, test } from 'vitest';
import { startTemporal, startWorker } from '../fixtures/running-worker.js';

test('OBS-8 OBS-15 WRK-41 the started Worker exports its Pino records and measures its pg statements', async () => {
  const databaseUrl = process.env.DB_TEST_ADMIN_URL ?? '';
  assert.ok(databaseUrl, 'start the services: scripts/test-services.sh start');
  const collector = await grpcReceiver();
  onTestFinished(() => collector.close());
  const temporal = await startTemporal();
  const worker = await startWorker({
    TEMPORAL_ADDRESS: temporal.address,
    DATABASE_URL: databaseUrl,
    OTEL_SDK_DISABLED: 'false',
    OTEL_EXPORTER_OTLP_ENDPOINT: collector.endpoint,
    DEPLOYMENT_ENVIRONMENT: 'production',
  });
  // Readiness asks the database (WRK-14); a stop sends what is queued.
  await worker.serves(20);

  worker.signal('SIGTERM');
  assert.equal(await worker.exited, 0);

  assert.match(collector.bodies('logs'), /worker starting/);
  assert.match(collector.bodies('metrics'), /db\.client\.operation\.duration/);
}, 30_000);
