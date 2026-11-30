import assert from 'node:assert/strict';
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

  it('rejects duplicate deployment or bucket ownership across scopes', () => {
    const a = config('13');
    const dupDeployment = { ...config('14'), deploymentId: a.deploymentId };
    const dupBucket = config('15', a.bucket);
    for (const b of [dupDeployment, dupBucket]) {
      assert.throws(
        () => createNamespaceResolver([a, b]),
        (error) => error instanceof LibraryError && error.code === 'conflict',
      );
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