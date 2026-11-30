import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { describe, it } from 'node:test';
import { DocumentVersioningError } from '@offscreen/document-versioning';
import { ObjectStorageError } from '@offscreen/object-storage';
import { commitmentNamespace } from '../dist/server/identity-codec.js';
import {
  createNamespaceResolver,
  verifyPinnedNodeHttpHandlerOptions,
} from '../dist/internal/namespace.js';

const TEST_DEADLINE_MS = 25_000;
const SCOPE_ID = '00000000-0000-4000-8000-0000000000f0';
const DEPLOYMENT_ID = '00000000-0000-4000-8001-0000000000f0';
const REGION = 'us-east-1';
const BUCKET = 'transport-lab';
const CREDS = {
  accessKeyId: 'AKIA0000000000000000',
  secretAccessKey: '0000000000000000000000000000000000000000',
  sessionToken: 'session-token',
};

function withDeadline(promise, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(
        () => reject(new Error(`test deadline exceeded: ${label}`)),
        TEST_DEADLINE_MS,
      );
    }),
  ]);
}

function parsePathStyle(url) {
  const pathname = new URL(url, 'http://127.0.0.1').pathname.replace(/^\/+/, '');
  const slash = pathname.indexOf('/');
  if (slash < 0) return { bucket: pathname, key: '' };
  return { bucket: pathname.slice(0, slash), key: pathname.slice(slash + 1) };
}

async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function createLoopbackS3Server(handlers) {
  const requests = [];
  const objects = new Map();
  const server = createServer(async (req, res) => {
    const route = handlers.route(req, { objects, requests });
    const method = req.method ?? 'GET';
    const { bucket, key } = parsePathStyle(req.url ?? '/');
    requests.push({ method, bucket, key });
    try {
      await route({ req, res, method, bucket, key, objects, requests });
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500);
      }
      res.end();
      throw error;
    }
  });

  return {
    requests,
    objects,
    async listen() {
      await new Promise((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
      });
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      return `http://127.0.0.1:${address.port}`;
    },
    async close() {
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

function makeResolver(endpoint, observeOrigin) {
  const trusted = {
    scopeId: SCOPE_ID,
    deploymentId: DEPLOYMENT_ID,
    endpoint,
    region: REGION,
    bucket: BUCKET,
    credentials: CREDS,
  };
  const commitment = commitmentNamespace({
    deploymentId: trusted.deploymentId,
    endpoint: trusted.endpoint,
    region: trusted.region,
    bucket: trusted.bucket,
  });
  const descriptor = JSON.parse(commitment.canonical);
  const ref = {
    storageScopeId: trusted.scopeId,
    namespaceDigest: commitment.digest,
  };
  const resolver = createNamespaceResolver([trusted], observeOrigin);
  const versioning = resolver.resolveNamespace(ref, descriptor);
  return {
  ...resolver,
  versioning,
  store: versioning.store,
  ref,
  descriptor,
  };
}

async function settle(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe('transport discriminators', () => {
  it('pinned NodeHttpHandler accepts four timeout options', () => {
    const status = verifyPinnedNodeHttpHandlerOptions();
    assert.equal(status.accepted, true, status.accepted ? '' : status.error);
  });

  it('GET returns a known body and length', async () => {
    await withDeadline((async () => {
      const key = 'objects/known.bin';
      const body = Buffer.from('alpha-beta-gamma');
      const lab = createLoopbackS3Server({
        route: () => async ({ res, key: objectKey, objects }) => {
          if (objectKey !== key) {
            res.writeHead(404);
            res.end();
            return;
          }
          const bytes = objects.get(objectKey) ?? body;
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(bytes.length),
          });
          res.end(bytes);
        },
      });
      const endpoint = await lab.listen();
      const { store, close } = makeResolver(endpoint);
      lab.objects.set(key, body);
      const read = await store.get(key, body.length);
      assert.deepEqual(Buffer.from(read), body);
      close();
      await lab.close();
    })(), 'GET known body');
  });

  it('over-cap iterator read is cancelled with too-large', async () => {
    await withDeadline((async () => {
      const key = 'objects/large.bin';
      const body = Buffer.alloc(64 * 1024, 0x61);
      const lab = createLoopbackS3Server({
        route: () => async ({ res, key: objectKey }) => {
          assert.equal(objectKey, key);
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(body.length),
          });
          res.end(body);
        },
      });
      const endpoint = await lab.listen();
      const { store, close } = makeResolver(endpoint);
      await assert.rejects(
        () => store.get(key, 1024),
        (error) => error instanceof ObjectStorageError && error.code === 'too-large',
      );
      close();
      await lab.close();
    })(), 'over-cap cancellation');
  });

  it('truncated content-length is unavailable', async () => {
    await withDeadline((async () => {
      const key = 'objects/truncated.bin';
      const lab = createLoopbackS3Server({
        route: () => async ({ res, method, key: objectKey }) => {
          if (method !== 'GET' || objectKey !== key) {
            res.writeHead(404);
            res.end();
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': '128',
          });
          res.end(Buffer.from('short'));
        },
      });
      const endpoint = await lab.listen();
      const { store, close } = makeResolver(endpoint);
      await assert.rejects(
        () => store.get(key, 256),
        (error) =>
          error instanceof ObjectStorageError && error.code === 'unavailable',
      );
      close();
      await lab.close();
    })(), 'truncated content-length');
  });

  it('premature socket close is unavailable', async () => {
    await withDeadline((async () => {
      const key = 'objects/premature.bin';
      const lab = createLoopbackS3Server({
        route: () => async ({ req, res, method, key: objectKey }) => {
          if (method !== 'GET' || objectKey !== key) {
            res.writeHead(404);
            res.end();
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': '32',
          });
          res.write(Buffer.from('partial-body-chunk-00'));
          req.socket.destroy();
        },
      });
      const endpoint = await lab.listen();
      const { store, close } = makeResolver(endpoint);
      await assert.rejects(
        () => store.get(key, 64),
        (error) =>
          error instanceof ObjectStorageError && error.code === 'unavailable',
      );
      close();
      await lab.close();
    })(), 'premature close');
  });

  it('delayed headers exceed the 5s request timeout', async () => {
    await withDeadline((async () => {
      const key = 'objects/delayed-headers.bin';
      const lab = createLoopbackS3Server({
        route: () => async ({ res, key: objectKey }) => {
          assert.equal(objectKey, key);
          await settle(6000);
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': '4',
          });
          res.end('done');
        },
      });
      const endpoint = await lab.listen();
      const { store, close } = makeResolver(endpoint);
      const started = Date.now();
      await assert.rejects(
        () => store.get(key, 16),
        (error) =>
          error instanceof ObjectStorageError && error.code === 'unavailable',
      );
      assert.ok(Date.now() - started < TEST_DEADLINE_MS);
      close();
      await lab.close();
    })(), 'delayed headers');
  });

  it('headers then body stall exceed socket inactivity timeout', async () => {
    await withDeadline((async () => {
      const key = 'objects/header-stall.bin';
      const lab = createLoopbackS3Server({
        route: () => async ({ res, key: objectKey }) => {
          assert.equal(objectKey, key);
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': '32',
          });
          res.write(Buffer.from('first-chunk-is-here-now'));
          await settle(6000);
          res.end(Buffer.from('late-tail'));
        },
      });
      const endpoint = await lab.listen();
      const { store, close } = makeResolver(endpoint);
      await assert.rejects(
        () => store.get(key, 64),
        (error) =>
          error instanceof ObjectStorageError && error.code === 'unavailable',
      );
      close();
      await lab.close();
    })(), 'headers then stall');
  });

  it('trickle then complete body succeeds without a hard total deadline', async () => {
    await withDeadline((async () => {
      const key = 'objects/trickle.bin';
      const body = Buffer.alloc(8 * 1024, 0x7a);
      const lab = createLoopbackS3Server({
        route: () => async ({ res, key: objectKey }) => {
          assert.equal(objectKey, key);
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(body.length),
          });
          const chunkSize = 256;
          for (let offset = 0; offset < body.length; offset += chunkSize) {
            res.write(body.subarray(offset, offset + chunkSize));
            await settle(250);
          }
          res.end();
        },
      });
      const endpoint = await lab.listen();
      const { store, close } = makeResolver(endpoint);
      const started = Date.now();
      const read = await store.get(key, body.length);
      assert.ok(Date.now() - started > 5000);
      assert.equal(read.byteLength, body.length);
      close();
      await lab.close();
    })(), 'trickle then complete');
  });

  it('PUT stores bytes then drops the response once with at most one readback', async () => {
    await withDeadline((async () => {
      const docId = '00000000-0000-4000-8000-0000000000d1';
      const lab = createLoopbackS3Server({
        route: () => async ({ req, res, method, key, objects }) => {
          if (method === 'PUT') {
            const body = await readRequestBody(req);
            objects.set(key, body);
            req.socket.destroy();
            return;
          }
          if (method === 'GET') {
            res.writeHead(404);
            res.end();
          }
        },
      });
      const endpoint = await lab.listen();
      const events = [];
      const { versioning, close } = makeResolver(endpoint, (event) => {
        events.push(event);
      });
      await assert.rejects(
        () =>
          versioning.create({
            documentId: docId,
            content: { kind: 'markdown', body: 'Transport PUT drop.' },
          }),
        (error) =>
          error instanceof DocumentVersioningError &&
          error.code === 'unavailable',
      );
      const puts = lab.requests.filter((entry) => entry.method === 'PUT');
      const gets = lab.requests.filter((entry) => entry.method === 'GET');
      assert.equal(puts.length, 1);
      assert.ok(gets.length <= 1);
      assert.ok(events.some((event) => event.event === 'send-start'));
      close();
      await lab.close();
    })(), 'PUT drop response');
  });

  it('four trickle reads stay in flight and the fifth is busy', async () => {
    await withDeadline((async () => {
      const docs = [
        '00000000-0000-4000-8000-0000000000e1',
        '00000000-0000-4000-8000-0000000000e2',
        '00000000-0000-4000-8000-0000000000e3',
        '00000000-0000-4000-8000-0000000000e4',
      ];
      const lab = createLoopbackS3Server({
        route: () => async ({ res, method }) => {
          if (method !== 'GET') {
            res.writeHead(405);
            res.end();
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': '8192',
          });
          const chunk = Buffer.alloc(256, 0x5a);
          for (let index = 0; index < 24; index += 1) {
            res.write(chunk);
            await settle(250);
          }
          res.end();
        },
      });
      const endpoint = await lab.listen();
      const events = [];
      const { versioning, close } = makeResolver(endpoint, (event) => {
        events.push(event);
      });
      const ref = (documentId) => ({
        documentId,
        revisionId:
          '5ebe7cb4a6b2669eb866bb53790fde396022ea5d1725d8b8b612f80ddbbb6824',
        generation: 1,
      });
      const pending = docs.map((documentId) => versioning.read(ref(documentId)));
      await settle(1500);
      assert.equal(versioning.inFlight, 4);
      await assert.rejects(
        () =>
          versioning.read({
            documentId: '00000000-0000-4000-8000-0000000000e5',
            revisionId:
              '91675998e485f93b771776fc3a694b861ad6d39721a51b8885398b9074085497',
            generation: 1,
          }),
        (error) =>
          error instanceof DocumentVersioningError && error.code === 'busy',
      );
      const startsBeforeSettle = events.filter(
        (event) => event.event === 'send-start',
      ).length;
      await Promise.allSettled(pending);
      const startsAfterSettle = events.filter(
        (event) => event.event === 'send-start',
      ).length;
      assert.equal(startsBeforeSettle, 4);
      assert.equal(startsAfterSettle, 4);
      close();
      await lab.close();
    })(), 'four in flight fifth busy');
  });
});