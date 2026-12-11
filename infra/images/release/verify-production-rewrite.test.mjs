import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  assertReleaseArtifact,
  verifyArtifactDir,
} from './verify-production-rewrite.mjs';

const entry = {
  source: '/api/:path*',
  destination: 'http://127.0.0.1:3001/api/:path*',
};

describe('release artifact', () => {
  it('accepts an empty rewrite array or three empty native phases', () => {
    assert.doesNotThrow(() => assertReleaseArtifact({ rewrites: [] }));
    assert.doesNotThrow(() =>
      assertReleaseArtifact({
        rewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
      }),
    );
    assert.doesNotThrow(() => assertReleaseArtifact({ rewrites: {} }));
  });

  it('refuses any rewrite in any phase, including the development /api rewrite', () => {
    assert.throws(
      () => assertReleaseArtifact({ rewrites: [entry] }),
      /rewrites/,
    );
    for (const phase of ['beforeFiles', 'afterFiles', 'fallback']) {
      assert.throws(
        () => assertReleaseArtifact({ rewrites: { [phase]: [entry] } }),
        /rewrites/,
        phase,
      );
    }
  });

  it('refuses malformed, missing or extra shapes', () => {
    for (const bad of [
      null,
      [],
      'x',
      {},
      { rewrites: null },
      { rewrites: 'x' },
      { rewrites: { extra: [] } },
      { rewrites: { afterFiles: {} } },
    ]) {
      assert.throws(
        () => assertReleaseArtifact(bad),
        /artifact verification failed/,
      );
    }
  });
});

describe('verifyArtifactDir', () => {
  const withDir = (manifest, run) => {
    const dir = mkdtempSync(join(tmpdir(), 'artifact-'));
    try {
      if (manifest !== undefined)
        writeFileSync(join(dir, 'routes-manifest.json'), manifest);
      run(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('reads the manifest from the .next directory', () => {
    withDir(
      JSON.stringify({
        rewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
      }),
      (dir) => assert.doesNotThrow(() => verifyArtifactDir(dir)),
    );
    withDir(JSON.stringify({ rewrites: [entry] }), (dir) =>
      assert.throws(() => verifyArtifactDir(dir), /rewrites/),
    );
  });

  it('refuses a missing or malformed manifest', () => {
    withDir(undefined, (dir) =>
      assert.throws(() => verifyArtifactDir(dir), /cannot read/),
    );
    withDir('{', (dir) =>
      assert.throws(() => verifyArtifactDir(dir), /cannot read/),
    );
  });
});
