// The built process as an operator starts it: a setting is refused, or its transport is not
// there, and it reports so and exits nonzero. Needs no service. Each start loads the whole
// program and the last waits out the Temporal client's own ten seconds, so this is no unit test.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onTestFinished, test } from 'vitest';
import { recordsOf } from '../fixtures/logger.js';

const main = fileURLToPath(new URL('../../dist/main.js', import.meta.url));

// Its last start waits out the Temporal client's own ten seconds.
test(
  'WRK-2 WRK-23 WRK-25 WRK-33 WRK-34: the process reports a refused setting or an unreachable Temporal and exits 1',
  { timeout: 30_000 },
  () => {
    const directory = mkdtempSync(join(tmpdir(), 'worker-'));
    onTestFinished(() => {
      rmSync(directory, { recursive: true, force: true });
    });
    const script = join(directory, 'script.mjs');
    writeFileSync(
      script,
      'export const script = () => new Response();\nexport const generation = () => new Response();\n',
    );
    const complete = {
      WORKER_ROLE: 'story-play',
      OFFSCREEN_DEPLOYMENT: 'development-poc',
      TEMPORAL_ADDRESS: '127.0.0.1:1',
      TEMPORAL_NAMESPACE: 'default',
      TEMPORAL_TASK_QUEUE: 'story-play',
      WORKER_DEPLOYMENT_NAME: 'story-play',
      WORKER_BUILD_ID: 'test',
      OBJECT_STORAGE_BUCKET: 'bucket',
      OBJECT_STORAGE_REGION: 'local',
      PAYLOAD_CODEC_KEYS: JSON.stringify({
        current: { id: 'k1', key: Buffer.alloc(32).toString('base64url') },
      }),
      WRITER_ROUTES: JSON.stringify({
        scripted: {
          supplier: 'scripted',
          providerId: 'p',
          modelId: 'm',
          endpoint: 'https://provider.invalid/v1/chat/completions',
          unitPrices: {
            inputMicrousdPerMillionTokens: '1',
            outputMicrousdPerMillionTokens: '1',
          },
          maxOutputTokensPerStep: 65536,
          capMicrousd: { opening: '1', continuation: '1' },
        },
      }),
      MODELS_SCRIPT_MODULE: script,
      DATABASE_URL: 'postgres://u:secret-canary@127.0.0.1:1/db',
    };
    const failed = ['worker starting', 'worker failed'];
    const starts: readonly (readonly [
      env: Readonly<Record<string, string>>,
      stderr: string,
      messages: readonly string[],
    ])[] = [
      [
        { ...complete, OTEL_SDK_DISABLED: 'secret-canary' },
        'Invalid telemetry configuration: OTEL_SDK_DISABLED\n',
        [],
      ],
      [
        { ...complete, WORKER_ROLE: 'secret-canary' },
        'Invalid Worker configuration: WORKER_ROLE\n',
        failed,
      ],
      [complete, '', failed],
    ];
    for (const [env, stderr, messages] of starts) {
      const result = spawnSync(process.execPath, [main], {
        encoding: 'utf8',
        timeout: 30_000,
        env,
      });
      assert.equal(result.signal, null);
      assert.equal(result.status, 1);
      assert.equal(result.stderr, stderr);
      assert.deepEqual(
        recordsOf(result.stdout.split('\n').filter(Boolean)).map(
          ({ msg }) => msg,
        ),
        messages,
      );
      assert.doesNotMatch(result.stdout, /secret-canary/);
    }
  },
);
