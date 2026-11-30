import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { describe, it } from 'node:test';
import { DocumentVersioningError } from '@offscreen/document-versioning';
import { commitmentNamespace } from '../dist/server/identity-codec.js';
import { createNamespaceResolver } from '../dist/internal/namespace.js';

const SCOPE_ID = '00000000-0000-4000-8000-0000000000a0';
const DEPLOYMENT_ID = '00000000-0000-4000-8001-0000000000a0';
const trustedFor = (endpoint) => ({
  scopeId: SCOPE_ID,
  deploymentId: DEPLOYMENT_ID,
  endpoint,
  region: 'us-east-1',
  bucket: 'resolver-lab',
  credentials: {
    accessKeyId: 'AKIA0000000000000000',
    secretAccessKey: '0000000000000000000000000000000000000000',
    sessionToken: 'session-token',
  },
});
const src = (name) => readFileSync(new URL(`../src/server/${name}.ts`, import.meta.url), 'utf8');

describe('LIB-E1-R02 T02 factory-lifetime resolver', () => {
  it('only service.ts constructs a resolver; use-case modules take deps.resolver', () => {
    for (const name of ['navigation', 'workbench', 'publication', 'reference-releases']) {
      const text = src(name);
      assert.doesNotMatch(text, /createNamespaceResolver/, name);
      assert.doesNotMatch(text, /resolver\.close\(\)|closeResolver/, name);
      assert.match(text, /deps\.resolver/, name);
    }
    const service = src('service');
    assert.equal(service.match(/createNamespaceResolver\(/g).length, 1);
    assert.match(service, /createNamespaceResolver\(namespaces, input\.observeOrigin\)/);
    assert.match(service, /ownedResolver\.close\(\)/);
  });

  it('second operation reuses the same scope runtime; four admitted, fifth busy; one handler', async () => {
    const gates = [];
    let releaseAll;
    const barrier = new Promise((resolve) => {
      releaseAll = resolve;
    });
    const server = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': '1' });
      gates.push(1);
      barrier.then(() => res.end('x'));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${server.address().port}`;
    const events = [];
    const trusted = trustedFor(endpoint);
    const resolver = createNamespaceResolver([trusted], (event) => events.push(event));
    const commitment = commitmentNamespace({
      deploymentId: trusted.deploymentId,
      endpoint,
      region: trusted.region,
      bucket: trusted.bucket,
    });
    const descriptor = JSON.parse(commitment.canonical);
    const ref = { storageScopeId: SCOPE_ID, namespaceDigest: commitment.digest };
    try {
      const first = resolver.resolveNamespace(ref, descriptor);
      const second = resolver.resolveNamespace(ref, descriptor);
      assert.equal(second, first, 'same D01 instance per scope');
      const rev = '5ebe7cb4a6b2669eb866bb53790fde396022ea5d1725d8b8b612f80ddbbb6824';
      const doc = (n) => `00000000-0000-4000-8000-0000000000b${n}`;
      const pending = [1, 2, 3, 4].map((n) =>
        first.read({ documentId: doc(n), revisionId: rev, generation: 1 }),
      );
      const deadline = Date.now() + 10_000;
      while (gates.length < 4 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 10));
      }
      assert.equal(gates.length, 4, 'four admitted to origin');
      await assert.rejects(
        () => second.read({ documentId: doc(5), revisionId: rev, generation: 1 }),
        (e) => e instanceof DocumentVersioningError && e.code === 'busy',
      );
      assert.equal(gates.length, 4, 'fifth refused before origin');
      releaseAll();
      await Promise.allSettled(pending);
      const scopes = new Set(events.map((e) => e.scopeId));
      assert.deepEqual([...scopes], [SCOPE_ID]);
      assert.equal(events.filter((e) => e.event === 'send-start').length, 4);
    } finally {
      releaseAll();
      resolver.close();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
