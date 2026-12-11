import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { productionWorkspaceClosure } from './production-workspace-closure.mjs';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

test('API production closure is the API plus its runtime workspace dependencies', () => {
  assert.deepEqual(productionWorkspaceClosure(repoRoot, 'apps/api'), [
    'apps/api',
    'packages/foundation/db',
    'packages/foundation/observability',
    'packages/platform/authn',
  ]);
});

test('Web closure keeps its runtime packages; the dormant Worker has no workspace dependencies', () => {
  const web = productionWorkspaceClosure(repoRoot, 'apps/web');
  assert.deepEqual(web, [
    'apps/web',
    'packages/foundation/observability',
    'packages/platform/authn',
    'packages/web/authn',
  ]);
  // The Web server never reaches the database package or the API application.
  for (const forbidden of ['packages/foundation/db', 'apps/api']) {
    assert.equal(web.includes(forbidden), false, forbidden);
  }
  assert.deepEqual(productionWorkspaceClosure(repoRoot, 'apps/worker'), [
    'apps/worker',
  ]);
  assert.throws(
    () => productionWorkspaceClosure(repoRoot, 'apps/game-authority'),
    /unknown workspace path/,
  );
});

test('devDependencies and unknown workspace specs are rejected', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'ma12-closure-'));
  writeWorkspace(root, 'apps/demo', {
    name: '@offscreen/demo',
    dependencies: { '@offscreen/kept': 'workspace:*' },
    devDependencies: { '@offscreen/dev-only': 'workspace:*' },
  });
  writeWorkspace(root, 'packages/kept', {
    name: '@offscreen/kept',
    dependencies: { '@offscreen/cycle': 'workspace:*' },
  });
  writeWorkspace(root, 'packages/cycle', {
    name: '@offscreen/cycle',
    dependencies: { '@offscreen/kept': 'workspace:*' },
  });
  writeWorkspace(root, 'packages/dev-only', { name: '@offscreen/dev-only' });

  assert.deepEqual(productionWorkspaceClosure(root, 'apps/demo'), [
    'apps/demo',
    'packages/cycle',
    'packages/kept',
  ]);

  writeWorkspace(root, 'apps/broken', {
    name: '@offscreen/broken',
    dependencies: { '@offscreen/missing': 'workspace:*' },
  });
  assert.throws(
    () => productionWorkspaceClosure(root, 'apps/broken'),
    /unknown workspace dependency @offscreen\/missing/,
  );
  assert.throws(
    () => productionWorkspaceClosure(root, 'apps/not-a-workspace'),
    /unknown workspace path/,
  );
});

test(
  'prepared API runtime tree resolves @offscreen/db',
  {
    skip: !existsSync(path.join(repoRoot, 'apps/api/dist')),
  },
  () => {
    const output = mkdtempSync(path.join(tmpdir(), 'ma12-runtime-'));
    try {
      const prepared = spawnSync(
        'bash',
        [
          path.join(repoRoot, 'infra/images/release/prepare-runtime-tree.sh'),
          'apps/api',
          output,
        ],
        { cwd: repoRoot, encoding: 'utf8' },
      );
      assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
      assert.equal(
        spawnSync('test', [
          '-d',
          path.join(output, 'packages/platform/lab-support'),
        ]).status,
        1,
      );
      assert.equal(
        spawnSync('test', ['-d', path.join(output, 'tools/api-lab')]).status,
        1,
      );
      const resolved = createRequire(
        path.join(output, 'apps/api/package.json'),
      ).resolve('@offscreen/db');
      assert.equal(resolved.startsWith(`${output}${path.sep}`), true);

      rmSync(path.join(output, 'packages/foundation/db'), {
        recursive: true,
        force: true,
      });
      assert.throws(() =>
        createRequire(path.join(output, 'apps/api/package.json')).resolve(
          '@offscreen/db',
        ),
      );
    } finally {
      rmSync(output, { recursive: true, force: true });
    }
  },
);

test('native Dockerfiles prune with turbo and do not use the closure helpers', () => {
  const imagesDir = path.join(repoRoot, 'infra/images');
  for (const file of ['Dockerfile.api', 'Dockerfile.web']) {
    const dockerfile = readFileSync(path.join(imagesDir, file), 'utf8');
    assert.match(dockerfile, /turbo prune @offscreen\/(api|web) --docker/);
    assert.doesNotMatch(
      dockerfile,
      /production-workspace-closure|prepare-runtime-tree/,
    );
  }
});

function writeWorkspace(root, relative, manifest) {
  const dir = path.join(root, relative);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest));
}
