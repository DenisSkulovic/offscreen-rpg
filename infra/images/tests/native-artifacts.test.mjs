import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const read = (file) => readFileSync(join(repoRoot, file), 'utf8');

const NODE_IMAGE =
  'docker.io/library/node:24.19.0-bookworm-slim@sha256:a9f5f7c91a432850b2a8a7797adf5eadb6c733ceed61167806cee7ea7fbc29df';

const DOCKERFILES = {
  api: read('infra/images/Dockerfile.api'),
  web: read('infra/images/Dockerfile.web'),
};

test('both images start from the pinned toolchain and the pinned pnpm', () => {
  const pin = read('infra/images/common/toolchain.pin');
  assert.match(
    pin,
    /NODE_DIGEST=sha256:a9f5f7c91a432850b2a8a7797adf5eadb6c733ceed61167806cee7ea7fbc29df/,
  );
  for (const [name, text] of Object.entries(DOCKERFILES)) {
    const froms = [...text.matchAll(/^FROM (\S+)/gm)].map((m) => m[1]);
    assert.ok(froms.includes(NODE_IMAGE), name);
    assert.ok(
      froms.every(
        (from) => from === NODE_IMAGE || /^(base|prune|build)$/.test(from),
      ),
      `${name}: no unpinned base image`,
    );
    assert.match(text, /corepack prepare pnpm@11\.19\.0 --activate/, name);
    assert.match(text, /turbo prune @offscreen\/\w+ --docker/, name);
    assert.match(text, /pnpm install --frozen-lockfile/, name);
  }
  assert.match(read('package.json'), /"packageManager": "pnpm@11\.19\.0"/);
});

test('images carry no secrets, build-time origins or legacy roles', () => {
  for (const [name, full] of Object.entries(DOCKERFILES)) {
    const text = full.replace(/^\s*#.*$/gm, '');
    const args = [...text.matchAll(/^ARG (\w+)/gm)].map((m) => m[1]);
    assert.deepEqual(
      args,
      ['BUILD_ID'],
      `${name}: only the build identity is a build argument`,
    );
    assert.doesNotMatch(
      text,
      /API_INTERNAL_URL|DATABASE_URL|SECRET|PASSWORD|\.env/,
      name,
    );
    assert.doesNotMatch(
      text,
      /game-authority|worker|temporal|release-process-env-shim/i,
      name,
    );
  }
});

test('runtime stages are nonroot with direct commands and no shim', () => {
  assert.match(DOCKERFILES.api, /^USER 1000:1000$/m);
  assert.match(
    DOCKERFILES.api,
    /^CMD \["node", "apps\/api\/dist\/src\/main\.js"\]$/m,
  );
  assert.match(DOCKERFILES.api, /^EXPOSE 3001$/m);
  assert.match(DOCKERFILES.web, /^USER 1001:1001$/m);
  assert.match(DOCKERFILES.web, /^CMD \["node", "server\.js"\]$/m);
  assert.match(DOCKERFILES.web, /^WORKDIR \/app\/apps\/web$/m);
  assert.match(DOCKERFILES.web, /^EXPOSE 3000$/m);
});

test('the Node preset emits external source maps without inline or declaration maps', () => {
  const nodePreset = read('packages/foundation/config/typescript/node.json');
  const parsed = JSON.parse(nodePreset);
  assert.equal(parsed.compilerOptions.sourceMap, true);
  assert.equal(parsed.compilerOptions.inlineSourceMap, undefined);
  assert.equal(parsed.compilerOptions.inlineSources, undefined);
  assert.equal(parsed.compilerOptions.declarationMap, undefined);
});

test('the API image strips first-party dist source maps before the runtime stage', () => {
  assert.match(
    DOCKERFILES.api,
    /find \.\/apps \.\/packages[\s\S]*-type d -name node_modules -prune[\s\S]*-path '\*\/dist\/\*' -name '\*\.js\.map' -type f -exec rm -- \{\} \+/,
  );
  const turboBuild = DOCKERFILES.api.indexOf(
    'pnpm exec turbo run build --filter=@offscreen/api',
  );
  const mapStrip = DOCKERFILES.api.indexOf(
    'find ./apps ./packages',
  );
  const runtimeCopy = DOCKERFILES.api.indexOf('COPY --from=build');
  assert.ok(turboBuild >= 0 && mapStrip > turboBuild && runtimeCopy > mapStrip);
});

test('the API image installs production dependencies only and keeps the migration CLI path', () => {
  assert.match(DOCKERFILES.api, /pnpm install --frozen-lockfile --prod/);
  // The migration Job runs this exact path from /app (see the chart).
  const chartJob = read('infra/workloads/chart/templates/migration-job.yaml');
  assert.match(
    chartJob,
    /packages\/foundation\/db\/dist\/src\/migrations\/cli\.js/,
  );
  assert.match(chartJob, /workingDir: \/app/);
});

test('the Web image is the Next standalone output with no baked API origin', () => {
  assert.match(DOCKERFILES.web, /\.next\/standalone/);
  assert.match(DOCKERFILES.web, /\.next\/static/);
  const nextConfig = read('apps/web/next.config.ts');
  assert.match(nextConfig, /output: 'standalone'/);
  assert.match(nextConfig, /PHASE_DEVELOPMENT_SERVER/);
});

test('the build context excludes secrets, VCS, build output and non-image trees', () => {
  const ignore = read('.dockerignore')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  for (const entry of [
    '.git',
    '.env',
    '.env.*',
    '*.pem',
    '*.key',
    '**/node_modules',
    '**/dist',
    '**/.next',
    'work',
    'docs',
  ]) {
    assert.ok(ignore.includes(entry), entry);
  }
  // The files a pruned install needs must stay in the context.
  for (const needed of [
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'patches',
    'turbo.json',
    'package.json',
    'apps',
    'packages',
  ]) {
    assert.ok(!ignore.includes(needed), needed);
  }
});
