import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
// Loaded here so that the case which starts for real only computes.
import './host/api-host.service.js';
import './host/story-runtime/story-runtime.service.js';
import './start-api.js';
import { startReleaseApi } from './start-release-api.js';

/** The release entry with a stand-in for all it would load: what that was started with. */
async function releaseEntry(env: Record<string, string>) {
  const starts: unknown[][] = [];
  await startReleaseApi(env, () =>
    Promise.resolve({
      startApi: (...args) => {
        starts.push(args);
        return Promise.resolve();
      },
    }),
  );
  return starts;
}

test('API-2 the release entry refuses either inspection setting before connecting', async (t) => {
  const written = t.mock.method(process.stderr, 'write', () => true);
  try {
    for (const name of ['DEV_INSPECTORS', 'PREVIEW_SUBSCRIBER_REDIS_URL']) {
      for (const value of ['', 'forged-value']) {
        process.exitCode = 0;
        written.mock.resetCalls();
        // Telemetry and every connection belong to the start, which is not even loaded.
        const starts = await releaseEntry({
          OFFSCREEN_DEPLOYMENT: 'development-poc',
          API_PORT: 'not-a-port',
          DATABASE_URL: 'not-a-url',
          [name]: value,
        });
        assert.deepEqual(starts, []);
        assert.equal(process.exitCode, 1);
        assert.deepEqual(
          written.mock.calls.map((call) => call.arguments),
          [['API release inspection configuration refused\n']],
        );
      }
    }
  } finally {
    process.exitCode = 0;
  }
});

test('API-2 API-3 the release entry adds no inspection or staff routes whatever the environment says', async () => {
  const env = {
    NODE_ENV: 'production',
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    ADMIN_DATABASE_URL: 'postgresql://game_admin_allowance:x@127.0.0.1/game',
  };
  // Only the local entries pass a second argument, which is what adds those routes.
  assert.deepEqual(await releaseEntry(env), [[env]]);
});

const isLogRecord = (value: unknown): value is { msg: string } =>
  typeof value === 'object' && value !== null && 'msg' in value;

/** One line of the process log. */
function logRecord(line: string) {
  const record: unknown = JSON.parse(line);
  assert.ok(isLogRecord(record));
  return record;
}

/** Keeps what a start writes; only stdout also carries the test runner's own report. */
function capture(t: TestContext) {
  const written = { stdout: [] as string[], stderr: [] as string[] };
  for (const name of ['stdout', 'stderr'] as const) {
    const stream = process[name];
    const write = stream.write.bind(stream);
    t.mock.method(stream, 'write', (chunk: string | Uint8Array) => {
      written[name].push(String(chunk));
      const ours = name === 'stderr' || String(chunk).startsWith('{"level"');
      return ours || write(chunk);
    });
  }
  return written;
}

test('API-59 a failed startup logs one static record and exits nonzero', async (t) => {
  const written = capture(t);
  try {
    // The entry's own loader: the real startup.
    await startReleaseApi({
      OTEL_SDK_DISABLED: 'true',
      API_PORT: 'SECRET-CANARY',
    });
    assert.equal(process.exitCode, 1);
  } finally {
    t.mock.restoreAll();
    process.exitCode = 0;
  }
  const output = [...written.stdout, ...written.stderr];
  assert.ok(!output.join('').includes('SECRET-CANARY'));
  assert.deepEqual(written.stderr, []);
  const records = written.stdout
    .filter((chunk) => chunk.startsWith('{"level"'))
    .map((line) => logRecord(line));
  assert.equal(records.length, 1);
  assert.equal(records[0]?.msg, 'api startup failed');
  assert.deepEqual(Object.keys(records[0]).sort(), [
    'level',
    'msg',
    'service',
    'time',
  ]);
});
