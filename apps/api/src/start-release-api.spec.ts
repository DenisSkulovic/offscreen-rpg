import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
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

test('API-2 the release entry refuses either inspection setting before connecting', async () => {
  const written = vi
    .spyOn(process.stderr, 'write')
    .mockImplementation(() => true);
  try {
    for (const name of ['DEV_INSPECTORS', 'PREVIEW_SUBSCRIBER_REDIS_URL']) {
      for (const value of ['', 'forged-value']) {
        process.exitCode = 0;
        written.mockClear();
        // Telemetry and every connection belong to the start, which is not even loaded.
        const starts = await releaseEntry({
          OFFSCREEN_DEPLOYMENT: 'development-poc',
          API_PORT: 'not-a-port',
          DATABASE_URL: 'not-a-url',
          [name]: value,
        });
        assert.deepEqual(starts, []);
        assert.equal(process.exitCode, 1);
        assert.deepEqual(written.mock.calls, [
          ['API release inspection configuration refused\n'],
        ]);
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

/** Keeps what a start writes. */
function capture() {
  const written = { stdout: [] as string[], stderr: [] as string[] };
  for (const name of ['stdout', 'stderr'] as const) {
    vi.spyOn(process[name], 'write').mockImplementation((chunk) => {
      written[name].push(String(chunk));
      return true;
    });
  }
  return written;
}

test('API-95 an invalid setting of telemetry fails like every other: one record with its name, nonzero', async () => {
  const written = capture();
  try {
    await startReleaseApi({
      OTEL_SDK_DISABLED: 'SECRET-CANARY',
      API_PORT: 'SECRET-CANARY',
    });
    assert.equal(process.exitCode, 1);
  } finally {
    vi.restoreAllMocks();
    process.exitCode = 0;
  }
  const [line = ''] = written.stdout;
  assert.equal(written.stdout.length, 1);
  assert.ok(!line.includes('SECRET-CANARY'));
  assert.match(line, /"msg":"api startup failed"/);
  assert.match(line, /OTEL_SDK_DISABLED/);
  assert.match(line, /API_PORT/);
});

test('API-59 a failed startup logs one static record and exits nonzero', async () => {
  const written = capture();
  try {
    // The entry's own loader: the real startup.
    await startReleaseApi({
      OTEL_SDK_DISABLED: 'true',
      API_PORT: 'SECRET-CANARY',
    });
    assert.equal(process.exitCode, 1);
  } finally {
    vi.restoreAllMocks();
    process.exitCode = 0;
  }
  const output = [...written.stdout, ...written.stderr];
  assert.ok(!output.join('').includes('SECRET-CANARY'));
  assert.deepEqual(written.stderr, []);
  const records = written.stdout.map((line) => logRecord(line));
  assert.equal(records.length, 1);
  assert.equal(records[0]?.msg, 'api startup failed');
  assert.deepEqual(Object.keys(records[0]).sort(), [
    'level',
    'msg',
    'service',
    'settings',
    'time',
  ]);
});
