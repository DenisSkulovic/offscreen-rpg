import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  LOCAL_FAMILIES,
  LOCAL_LOOPBACK_ORIGIN,
  assertLocalCompatArtifact,
  assertReleaseArtifact,
  verifyArtifactDir,
} from './verify-production-rewrite.mjs';

const required = (profile, extra = {}) => ({
  config: { env: { OFFSCREEN_WEB_ARTIFACT_PROFILE: profile, ...extra } },
});
const releaseArtifact = () => ({
  routesManifest: { rewrites: { beforeFiles: [], afterFiles: [], fallback: [] } },
  requiredServerFiles: required('release-edge'),
});
const localRewrites = () =>
  LOCAL_FAMILIES.flatMap((f) => [
    { source: `/api/${f}`, destination: `${LOCAL_LOOPBACK_ORIGIN}/api/${f}` },
    { source: `/api/${f}/:path*`, destination: `${LOCAL_LOOPBACK_ORIGIN}/api/${f}/:path*` },
  ]);
const localArtifact = () => ({
  routesManifest: { rewrites: { beforeFiles: [], afterFiles: localRewrites(), fallback: [] } },
  requiredServerFiles: required('local-compat'),
});

describe('release artifact', () => {
  it('accepts release-edge marker with zero rewrites (object and bare array)', () => {
    assert.doesNotThrow(() => assertReleaseArtifact(releaseArtifact()));
    assert.doesNotThrow(() =>
      assertReleaseArtifact({ ...releaseArtifact(), routesManifest: { rewrites: [] } }),
    );
  });

  it('rejects the local-compat artifact as a release', () => {
    assert.throws(() => assertReleaseArtifact(localArtifact()), /release-edge/);
    const relabeled = { ...localArtifact(), requiredServerFiles: required('release-edge') };
    assert.throws(() => assertReleaseArtifact(relabeled), /rewrite/);
  });

  it('rejects external or /api rewrites in every phase', () => {
    for (const phase of ['beforeFiles', 'afterFiles', 'fallback']) {
      const a = releaseArtifact();
      a.routesManifest.rewrites[phase] = [
        { source: '/api/stories', destination: 'http://game-api.ns.svc.cluster.local:3001/api/stories' },
      ];
      assert.throws(() => assertReleaseArtifact(a), /rewrite/, phase);
    }
    const a = releaseArtifact();
    a.routesManifest.rewrites.afterFiles = [{ source: '/x', destination: 'https://evil.example/x' }];
    assert.throws(() => assertReleaseArtifact(a), /rewrite/);
  });

  it('rejects missing, wrong or extra marker/env and baked origins', () => {
    const base = releaseArtifact();
    for (const bad of [{ config: {} }, {}, null, required('release-edgE'), required(undefined)]) {
      assert.throws(() => assertReleaseArtifact({ ...base, requiredServerFiles: bad }));
    }
    assert.throws(
      () =>
        assertReleaseArtifact({
          ...base,
          requiredServerFiles: required('release-edge', { API_PROXY_ORIGIN: 'http://x' }),
        }),
      /only the artifact profile marker/,
    );
    assert.throws(
      () =>
        assertReleaseArtifact({
          ...base,
          requiredServerFiles: {
            config: {
              env: {
                OFFSCREEN_WEB_ARTIFACT_PROFILE: 'release-edge',
                OFFSCREEN_WEB_API_NAMESPACE: 'game-api.prod.svc.cluster.local',
              },
            },
          },
        }),
      /only the artifact profile marker/,
    );
  });

  it('rejects malformed or unknown manifests', () => {
    const base = releaseArtifact();
    for (const routesManifest of [
      null,
      {},
      { rewrites: 'x' },
      { rewrites: { extra: [] } },
      { rewrites: { afterFiles: {} } },
      { rewrites: { afterFiles: [{ source: '/a' }] } },
    ]) {
      assert.throws(() => assertReleaseArtifact({ ...base, routesManifest }));
    }
  });
});

describe('local-compat artifact', () => {
  it('accepts exactly the fixed loopback family rewrites', () => {
    assert.doesNotThrow(() => assertLocalCompatArtifact(localArtifact()));
  });

  it('rejects a catch-all, wrong origin, missing family or release marker', () => {
    const catchAll = localArtifact();
    catchAll.routesManifest.rewrites.afterFiles = [
      { source: '/api/:path*', destination: `${LOCAL_LOOPBACK_ORIGIN}/api/:path*` },
    ];
    assert.throws(() => assertLocalCompatArtifact(catchAll), /fixed loopback/);
    const origin = localArtifact();
    origin.routesManifest.rewrites.afterFiles[0].destination = 'http://localhost:3001/api/me';
    assert.throws(() => assertLocalCompatArtifact(origin), /fixed loopback/);
    const missing = localArtifact();
    missing.routesManifest.rewrites.afterFiles.pop();
    assert.throws(() => assertLocalCompatArtifact(missing), /fixed loopback/);
    assert.throws(
      () => assertLocalCompatArtifact({ ...localArtifact(), requiredServerFiles: required('release-edge') }),
      /local-compat/,
    );
  });
});

describe('verifyArtifactDir', () => {
  it('reads built manifests; missing or malformed files fail closed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'next-artifact-'));
    try {
      assert.throws(() => verifyArtifactDir(dir), /cannot read/);
      const a = releaseArtifact();
      writeFileSync(join(dir, 'routes-manifest.json'), JSON.stringify(a.routesManifest));
      writeFileSync(join(dir, 'required-server-files.json'), '{not json');
      assert.throws(() => verifyArtifactDir(dir), /malformed JSON/);
      writeFileSync(join(dir, 'required-server-files.json'), JSON.stringify(a.requiredServerFiles));
      assert.doesNotThrow(() => verifyArtifactDir(dir, 'release-edge'));
      assert.throws(() => verifyArtifactDir(dir, 'local-compat'), /local-compat/);
      assert.throws(() => verifyArtifactDir(dir, 'bogus'), /unknown expected profile/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
