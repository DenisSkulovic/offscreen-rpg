import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { defaultPayloadConverter, type Payload } from '@temporalio/common';
import { LocalObjectStorage } from '@offscreen/object-storage/testing';
import { createCodecServer, decodeLimits } from '../../dist/codec-server.js';
import { createDataConverter, KeyRing } from '../../dist/index.js';

const UI = 'http://127.0.0.1:18233';

const converterFor = (
  storage: LocalObjectStorage,
  namespace: string,
  key = randomBytes(32),
) =>
  createDataConverter({
    keyRing: new KeyRing({ current: { id: 'dev', key } }),
    claimCheck: { storage, namespace, thresholdBytes: 1024 },
  });

async function encode(
  converter: ReturnType<typeof createDataConverter>,
  value: unknown,
) {
  let payloads: Payload[] = [defaultPayloadConverter.toPayload(value)];
  for (const codec of converter.payloadCodecs!)
    payloads = await codec.encode(payloads);
  return payloads;
}

const wire = (payloads: Payload[]) =>
  JSON.stringify({
    payloads: payloads.map(({ metadata, data }) => ({
      metadata: Object.fromEntries(
        Object.entries(metadata!).map(([k, v]) => [
          k,
          Buffer.from(v).toString('base64'),
        ]),
      ),
      data: Buffer.from(data!).toString('base64'),
    })),
  });

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'codec-server-'));
  const storage = new LocalObjectStorage(root);
  const converter = converterFor(storage, 'ns');
  const { server, loginPath } = createCodecServer({
    codecs: converter.payloadCodecs!,
    namespace: 'ns',
    uiOrigin: UI,
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const login = await fetch(origin + loginPath);
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  const post = (
    body: string,
    headers: Record<string, string | undefined> = {},
    path = '/decode',
    method = 'POST',
  ) => {
    const merged = {
      origin: UI,
      cookie,
      'x-namespace': 'ns',
      'content-type': 'application/json',
      ...headers,
    };
    return fetch(origin + path, {
      method,
      headers: Object.entries(merged).filter(
        (pair): pair is [string, string] => pair[1] !== undefined,
      ),
      ...(method === 'POST' && { body }),
    });
  };
  return {
    storage,
    converter,
    origin,
    post,
    loginCookie: login.headers.get('set-cookie')!,
    async cleanup() {
      server.closeAllConnections();
      server.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

const values = async (response: Response) => {
  const { payloads } = (await response.json()) as {
    payloads: { data: string }[];
  };
  return payloads.map((p) =>
    JSON.parse(Buffer.from(p.data, 'base64').toString('utf8')),
  );
};

test('a signed-in operator decodes inline and claim-check payloads', async () => {
  const s = await setup();
  try {
    const large = { passage: 'tide '.repeat(2000) };
    const small = await encode(s.converter, { step: 1 });
    const claimed = await encode(s.converter, large);
    assert.equal(
      Buffer.from(claimed[0]!.metadata!.encoding!).toString(),
      'offscreen/claim-v1',
    );
    const response = await s.post(wire([...small, ...claimed]));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), UI);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await values(response), [{ step: 1 }, large]);
    assert.match(s.loginCookie, /HttpOnly; SameSite=Strict; Path=\/decode/);
  } finally {
    await s.cleanup();
  }
});

test('no cookie, another origin, another namespace or another path decodes nothing', async () => {
  const s = await setup();
  try {
    const body = wire(await encode(s.converter, { secret: true }));
    const refusals: [Record<string, string | undefined>, number][] = [
      [{ cookie: undefined }, 401],
      [{ cookie: 'offscreen_codec_ns=guess' }, 401],
      [{ origin: undefined }, 403],
      [{ origin: 'http://localhost:18233' }, 403],
      [{ 'x-namespace': 'other' }, 403],
      [{ 'x-namespace': undefined }, 403],
      [{ 'content-type': 'text/plain' }, 415],
    ];
    for (const [headers, status] of refusals) {
      const response = await s.post(body, headers);
      assert.equal(response.status, status, JSON.stringify(headers));
      assert.equal(await response.text(), '');
    }
    assert.equal((await s.post(body, {}, '/encode')).status, 404);
    assert.equal((await s.post(body, {}, '/decode', 'GET')).status, 405);
    assert.equal((await fetch(`${s.origin}/login?token=guess`)).status, 401);

    const preflight = await s.post(
      '',
      { cookie: undefined },
      '/decode',
      'OPTIONS',
    );
    assert.equal(preflight.status, 204);
    const foreign = await s.post(
      '',
      { origin: 'http://evil.example' },
      '/decode',
      'OPTIONS',
    );
    assert.equal(foreign.status, 403);
    assert.equal(foreign.headers.get('access-control-allow-origin'), null);
  } finally {
    await s.cleanup();
  }
});

test('a request that reaches loopback under another host name is refused', async () => {
  const s = await setup();
  try {
    const status = await new Promise<number>((done) => {
      httpRequest(
        `${s.origin}/decode`,
        { method: 'OPTIONS', headers: { host: 'evil.example', origin: UI } },
        (response) => done(response.statusCode!),
      ).end();
    });
    assert.equal(status, 403);
  } finally {
    await s.cleanup();
  }
});

test('another checkout key or another namespace object is not decoded', async () => {
  const s = await setup();
  try {
    const otherKey = converterFor(s.storage, 'ns');
    assert.equal(
      (await s.post(wire(await encode(otherKey, { a: 1 })))).status,
      400,
    );
    // The reference names only a hash: the server reads under its own namespace.
    const otherNamespace = converterFor(s.storage, 'other');
    const claimed = await encode(otherNamespace, { a: 'x'.repeat(4000) });
    assert.equal((await s.post(wire(claimed))).status, 400);
  } finally {
    await s.cleanup();
  }
});

test('oversized and malformed requests are refused', async () => {
  const s = await setup();
  try {
    const one = await encode(s.converter, { a: 1 });
    const many = Array.from(
      { length: decodeLimits.payloads + 1 },
      () => one[0]!,
    );
    assert.equal((await s.post(wire(many))).status, 413);
    const claim = (size: number): Payload => ({
      metadata: { encoding: Buffer.from('offscreen/claim-v1') },
      data: Buffer.from(JSON.stringify({ sha256: 'a'.repeat(64), size })),
    });
    const heavy = [claim(20 * 1024 * 1024), claim(20 * 1024 * 1024)];
    assert.equal((await s.post(wire(heavy))).status, 413);
    const huge = 'x'.repeat(decodeLimits.requestBytes + 1);
    assert.equal(
      await s.post(huge).then(
        (response) => response.status,
        // The connection may close before the body is sent.
        () => 413,
      ),
      413,
    );
    for (const body of [
      '',
      'nonsense',
      '[]',
      '{"payloads":{}}',
      '{"payloads":[1]}',
    ])
      assert.equal((await s.post(body)).status, 400, body);
  } finally {
    await s.cleanup();
  }
});
