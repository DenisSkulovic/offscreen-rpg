import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { describe, it } from 'node:test';
import { commitmentNamespace } from '../dist/server/identity-codec.js';
import { LibraryError } from '../dist/server/capture.js';
import {
  createNamespaceResolver,
  verifyPinnedNodeHttpHandlerOptions,
} from '../dist/internal/namespace.js';

const CREDS = {
  accessKeyId: 'AKIA0000000000000000',
  secretAccessKey: '0000000000000000000000000000000000000000',
};

function scopeId(suffix) {
  return `00000000-0000-4000-8000-0000000000${suffix}`;
}

function deploymentId(suffix) {
  return `00000000-0000-4000-8001-0000000000${suffix}`;
}

function config(suffix, bucket = `lib-fixture-${suffix}`) {
  const sid = scopeId(suffix);
  const endpoint = `http://127.0.0.1:${19000 + Number(suffix)}`;
  return {
    scopeId: sid,
    deploymentId: deploymentId(suffix),
    endpoint,
    region: 'us-east-1',
    bucket,
    credentials: CREDS,
  };
}

function descriptorFromConfig(entry) {
  const commitment = commitmentNamespace({
    deploymentId: entry.deploymentId,
    endpoint: entry.endpoint,
    region: entry.region,
    bucket: entry.bucket,
  });
  return {
    descriptor: JSON.parse(commitment.canonical),
    digest: commitment.digest,
  };
}

function refFor(scope, digest) {
  return { storageScopeId: scope, namespaceDigest: digest };
}

describe('namespace resolver', () => {
  it('accepts a matching digest once and returns the same instance', () => {
    const trusted = config('04');
    const { descriptor, digest } = descriptorFromConfig(trusted);
    const events = [];
    const { resolveNamespace } = createNamespaceResolver([trusted], (event) => {
      events.push(event);
    });
    const ref = refFor(trusted.scopeId, digest);
    const first = resolveNamespace(ref, descriptor);
    const second = resolveNamespace(ref, descriptor);
    assert.equal(first, second);
    assert.equal(events.length, 0);
  });

  it('refuses a swapped bucket with zero HTTP calls', () => {
    const trusted = config('05');
    const swapped = config('05', 'lib-fixture-swapped');
    const { descriptor, digest } = descriptorFromConfig(swapped);
    const events = [];
    const { resolveNamespace } = createNamespaceResolver([trusted], (event) => {
      events.push(event);
    });
    const ref = refFor(trusted.scopeId, digest);
    assert.throws(
      () => resolveNamespace(ref, descriptor),
      (error) => error instanceof LibraryError && error.code === 'conflict',
    );
    assert.equal(events.length, 0);
  });

  it('refuses a changed digest with zero HTTP calls', () => {
    const trusted = config('06');
    const { descriptor } = descriptorFromConfig(trusted);
    const events = [];
    const { resolveNamespace } = createNamespaceResolver([trusted], (event) => {
      events.push(event);
    });
    const ref = refFor(trusted.scopeId, '0'.repeat(64));
    assert.throws(
      () => resolveNamespace(ref, descriptor),
      (error) => error instanceof LibraryError && error.code === 'invalid-input',
    );
    assert.equal(events.length, 0);
  });

  it('refuses a ninth distinct scope before construction', () => {
    const trusted = Array.from({ length: 9 }, (_, index) =>
      config(String(10 + index).padStart(2, '0')),
    );
    const { resolveNamespace } = createNamespaceResolver(trusted);
    for (const entry of trusted.slice(0, 8)) {
      const { descriptor, digest } = descriptorFromConfig(entry);
      resolveNamespace(refFor(entry.scopeId, digest), descriptor);
    }
    const ninth = trusted[8];
    const { descriptor, digest } = descriptorFromConfig(ninth);
    assert.throws(
      () => resolveNamespace(refFor(ninth.scopeId, digest), descriptor),
      (error) => error instanceof LibraryError && error.code === 'limit-exceeded',
    );
  });

  it('binds deploymentId distinct from scopeId and refuses a mismatched deployment with zero origin activity', () => {
    const trusted = config('07');
    assert.notEqual(trusted.scopeId, trusted.deploymentId);
    const good = descriptorFromConfig(trusted);
    assert.equal(good.descriptor[1], trusted.deploymentId);
    const other = { ...trusted, deploymentId: deploymentId('08') };
    const changed = descriptorFromConfig(other);
    assert.notEqual(changed.digest, good.digest);
    const events = [];
    const { resolveNamespace } = createNamespaceResolver([trusted], (event) => {
      events.push(event);
    });
    assert.throws(
      () => resolveNamespace(refFor(trusted.scopeId, changed.digest), changed.descriptor),
      (error) => error instanceof LibraryError && error.code === 'conflict',
    );
    assert.equal(events.length, 0);
    assert.ok(resolveNamespace(refFor(trusted.scopeId, good.digest), good.descriptor));
  });

  it('refuses a ref scope that differs from the configured scope', () => {
    const trusted = config('09');
    const foreign = config('12');
    const { descriptor, digest } = descriptorFromConfig(trusted);
    const { resolveNamespace } = createNamespaceResolver([trusted, foreign]);
    assert.throws(
      () => resolveNamespace(refFor(foreign.scopeId, digest), descriptor),
      (error) => error instanceof LibraryError && error.code === 'conflict',
    );
  });

  it('accepts three scopes on one deployment with three buckets', () => {
    const base = config('13');
    const three = [
      base,
      { ...config('14'), deploymentId: base.deploymentId, bucket: 'lib-fixture-b' },
      { ...config('15'), deploymentId: base.deploymentId, bucket: 'lib-fixture-c' },
    ];
    const { resolveNamespace } = createNamespaceResolver(three);
    for (const entry of three) {
      const { descriptor, digest } = descriptorFromConfig(entry);
      assert.ok(resolveNamespace(refFor(entry.scopeId, digest), descriptor));
    }
  });

  it('refuses a duplicate (deploymentId,bucket) pair and duplicate scope ids', () => {
    const a = config('13');
    const dupPair = { ...config('14'), deploymentId: a.deploymentId, bucket: a.bucket };
    assert.throws(
      () => createNamespaceResolver([a, dupPair]),
      (error) => error instanceof LibraryError && error.code === 'conflict',
    );
    assert.throws(
      () => createNamespaceResolver([a, { ...config('14'), scopeId: a.scopeId }]),
      (error) => error instanceof LibraryError && error.code === 'conflict',
    );
  });

  it('validates every configured descriptor at construction with zero origin activity', () => {
    const events = [];
    for (const patch of [{ endpoint: 'http://127.0.0.1' }, { bucket: 'Bad_Bucket' }, { region: 'US_East' }]) {
      assert.throws(
        () => createNamespaceResolver([config('13'), { ...config('14'), ...patch }], (e) => events.push(e)),
        (error) => error instanceof LibraryError && error.code === 'invalid-input',
        JSON.stringify(patch),
      );
    }
    assert.equal(events.length, 0);
  });

  it('detaches configuration: post-construction credential and field mutation changes nothing', async () => {
    const seen = [];
    const server = createServer((req, res) => {
      seen.push(String(req.headers.authorization));
      res.writeHead(404);
      res.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${server.address().port}`;
    const trusted = { ...config('13'), endpoint, credentials: { ...CREDS, sessionToken: 'tok' } };
    const { descriptor, digest } = descriptorFromConfig(trusted);
    const resolver = createNamespaceResolver([trusted]);
    trusted.credentials.accessKeyId = 'AKIAMUTATEDMUTATED00';
    trusted.credentials.secretAccessKey = 'mutated';
    trusted.bucket = 'mutated-bucket';
    try {
      const versioning = resolver.resolveNamespace(refFor(trusted.scopeId, digest), descriptor);
      await versioning
        .read({
          documentId: '00000000-0000-4000-8000-0000000000b1',
          revisionId: '5ebe7cb4a6b2669eb866bb53790fde396022ea5d1725d8b8b612f80ddbbb6824',
          generation: 1,
        })
        .catch(() => undefined);
      assert.ok(seen.length > 0, 'origin reached');
      for (const auth of seen) {
        assert.match(auth, /Credential=AKIA0000000000000000\//);
        assert.doesNotMatch(auth, /MUTATED/);
      }
    } finally {
      resolver.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('rejects non-canonical endpoints, regions and buckets', () => {
    const base = config('16');
    for (const patch of [
      { endpoint: 'http://127.0.0.1' },
      { endpoint: 'http://127.0.0.1:80' },
      { endpoint: 'http://127.0.0.1:19000/' },
      { endpoint: 'http://u@127.0.0.1:19000' },
      { endpoint: 'http://127.0.0.1:19000/p' },
      { endpoint: 'ftp://127.0.0.1:19000' },
      { region: 'US_East' },
      { bucket: 'AB' },
      { bucket: 'Bad_Bucket' },
    ]) {
      assert.throws(
        () => commitmentNamespace({ ...base, ...patch }),
        (error) => error instanceof LibraryError && error.code === 'invalid-input',
        JSON.stringify(patch),
      );
    }
  });

  it('records pinned NodeHttpHandler constructor acceptance', () => {
    const status = verifyPinnedNodeHttpHandlerOptions();
    assert.equal(status.accepted, true, status.accepted ? '' : status.error);
  });
});