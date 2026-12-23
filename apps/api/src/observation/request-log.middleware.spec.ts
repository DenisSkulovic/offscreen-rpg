import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  exchange,
  type ExchangeInput,
} from '../../test/fixtures/observation-exchange.js';
import { capturedLog } from '../../test/fixtures/observation-log.js';
import { requestLogging } from './request-log.middleware.js';

type Exchange = ReturnType<typeof exchange>;

/**
 * Serves one request behind the real middleware, lets `serve` answer or abandon it, and returns
 * every record written for it.
 */
async function recordsFor(
  serve: (served: Exchange) => Promise<void>,
  input: ExchangeInput = {},
  id: string = randomUUID(),
) {
  const { lines, logger } = capturedLog();
  const served = exchange({
    url: '/things/SECRET-PATH?token=SECRET-QUERY',
    headers: { authorization: 'Bearer SECRET-BEARER' },
    route: '/things/:id',
    ...input,
  });
  // As `createApp` composes them: the request has its id first.
  Object.assign(served.request, { id });
  let passedOn = false;
  requestLogging(logger)(served.request, served.response, () => {
    passedOn = true;
  });
  assert.ok(passedOn);
  await serve(served);
  // The connection closing after a finished response adds nothing.
  if (!served.response.closed) {
    await served.disconnect();
  }
  assert.ok(!JSON.stringify(lines).includes('SECRET'), 'no raw content');
  return lines;
}

const COMMON = [
  'level',
  'method',
  'msg',
  'requestId',
  'responseTime',
  'service',
];
const terminalCases: {
  name: string;
  serve: (served: Exchange) => Promise<void>;
  expected: Record<string, unknown>;
}[] = [
  {
    name: 'a completed 200',
    serve: ({ complete }) => complete('ok'),
    expected: { msg: 'request completed', level: 'info', status: 200 },
  },
  {
    name: 'a completed 500',
    serve: ({ response, complete }) => {
      Object.assign(response, { err: new Error('SECRET-ERROR') });
      response.statusCode = 500;
      return complete('SECRET-BODY');
    },
    expected: { msg: 'request failed', level: 'error', status: 500 },
  },
  {
    name: 'a completed streaming response',
    serve: ({ response, complete }) => {
      response.write('first');
      return complete('last');
    },
    expected: { msg: 'request completed', level: 'info', status: 200 },
  },
  {
    name: 'a disconnect before the headers',
    serve: ({ disconnect }) => disconnect(),
    expected: { msg: 'request aborted', level: 'info' },
  },
  {
    name: 'a disconnect after the headers',
    serve: ({ response, disconnect }) => {
      response.write('SECRET-CHUNK');
      return disconnect();
    },
    expected: { msg: 'request aborted', level: 'info', status: 200 },
  },
  {
    // `pino-http` takes its error callbacks for a 5xx status, finished or not.
    name: 'a disconnect before the headers of a response already marked 500',
    serve: ({ response, disconnect }) => {
      Object.assign(response, { err: new Error('SECRET-ERROR') });
      response.statusCode = 500;
      return disconnect();
    },
    expected: { msg: 'request aborted', level: 'info' },
  },
];

for (const { name, serve, expected } of terminalCases) {
  test(`API-48 ${name} writes one terminal record`, async () => {
    const records = await recordsFor(serve);
    assert.equal(records.length, 1);
    const [record] = records;
    assert.ok(record);
    assert.deepEqual(
      Object.fromEntries(
        Object.keys(expected).map((key) => [key, record[key]]),
      ),
      expected,
    );
    assert.deepEqual(
      Object.keys(record).sort(),
      [...COMMON, ...('status' in expected ? ['status'] : []), 'time'].sort(),
    );
    assert.equal(record.method, 'GET');
    assert.match(String(record.requestId), /^[0-9a-f-]{36}$/);
    assert.ok(Number(record.responseTime) >= 0);
  });
}

test('API-48 API-50 the record names a matched listed route by its template', async () => {
  const [record] = await recordsFor(({ complete }) => complete(), {
    route: '/api/stories/:storyId',
  });
  assert.equal(record?.route, '/api/stories/:storyId');
});

test('API-62 an unknown method and an id that is not ours never reach the record', async () => {
  const [record] = await recordsFor(
    ({ complete }) => complete(),
    { method: 'PROPFIND' },
    'SECRET-ID',
  );
  assert.equal(record?.method, 'OTHER');
  assert.equal(record.requestId, undefined);
});
