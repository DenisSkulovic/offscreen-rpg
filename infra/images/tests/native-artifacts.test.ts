import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { test } from 'vitest';
import { z } from 'zod';

const repoRoot = join(import.meta.dirname, '../../..');
const read = (file: string) => readFileSync(join(repoRoot, file), 'utf8');

const NODE_IMAGE =
  'docker.io/library/node:24.19.0-bookworm-slim@sha256:a9f5f7c91a432850b2a8a7797adf5eadb6c733ceed61167806cee7ea7fbc29df';

const DOCKERFILES = {
  api: read('infra/images/Dockerfile.api'),
  web: read('infra/images/Dockerfile.web'),
  worker: read('infra/images/Dockerfile.worker'),
};

test('IMG-1 images build from the pinned base, package manager and lockfile, pruned to one app', () => {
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
        (from = '') =>
          from === NODE_IMAGE || /^(base|prune|dependencies|build)$/.test(from),
      ),
      `${name}: no unpinned base image`,
    );
    assert.match(text, /corepack prepare pnpm@11\.19\.0 --activate/, name);
    assert.match(
      text,
      name === 'api'
        ? /turbo prune @offscreen\/api @offscreen\/storyteller-publish --docker/
        : new RegExp(`turbo prune @offscreen/${name} --docker`),
      name,
    );
    assert.match(text, /pnpm install --frozen-lockfile/, name);
  }
  assert.match(read('package.json'), /"packageManager": "pnpm@11\.19\.0"/);
});

test('IMG-2 IMG-6 only the build identity is a build argument; no secret or origin is baked in', () => {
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
    assert.doesNotMatch(text, /game-authority/i, name);
  }
});

test('IMG-7 the Worker image makes its bundle from its own build and names it', () => {
  const text = DOCKERFILES.worker;
  const built = text.indexOf(
    'pnpm exec turbo run build --filter=@offscreen/worker',
  );
  const bundled = text.indexOf(
    'node apps/worker/dist/bundle-workflows.entry.js apps/worker/dist/workflow-bundle.js',
  );
  assert.ok(
    built > 0 && bundled > built && text.indexOf('AS runtime') > bundled,
  );
  assert.match(
    text,
    /^ENV WORKFLOW_BUNDLE_PATH=\/app\/apps\/worker\/dist\/workflow-bundle\.js$/m,
  );
});

test('IMG-4 the Worker image takes a fresh production install and the build output only', () => {
  const text = DOCKERFILES.worker;
  const runtime = text.slice(text.indexOf('AS runtime'));
  const installed = text.slice(
    text.indexOf('AS dependencies'),
    text.indexOf('AS build'),
  );

  assert.match(
    installed,
    /pnpm install --frozen-lockfile --prod --filter-prod '@offscreen\/worker\.\.\.' --filter-prod '!@offscreen\/config'$/m,
  );
  assert.doesNotMatch(installed, /out\/full/);
  assert.deepEqual(
    runtime.split('\n').filter((line) => line.startsWith('COPY')),
    [
      'COPY --from=dependencies --chown=1000:1000 /app ./',
      'COPY --from=build --chown=1000:1000 --parents --exclude=**/*.js.map --exclude=**/.tsbuildinfo --exclude=**/testing --exclude=**/test-database --exclude=**/bundle-workflows.entry.* /app/./apps/*/dist /app/./packages/*/*/dist ./',
    ],
  );
});

test('IMG-3 IMG-13 runtime images run as a nonroot numeric user with a direct node command', () => {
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
  assert.match(DOCKERFILES.worker, /^USER 1000:1000$/m);
  assert.match(
    DOCKERFILES.worker,
    /^CMD \["node", "apps\/worker\/dist\/main\.js"\]$/m,
  );
  assert.match(DOCKERFILES.worker, /^EXPOSE 8081$/m);
});

test('the Node preset emits external source maps without inline or declaration maps', () => {
  const preset = read('packages/foundation/config/typescript/node.json');
  assert.match(preset, /"sourceMap": true/);
  assert.doesNotMatch(preset, /inlineSourceMap|inlineSources|declarationMap/);
});

test('IMG-4 the API image strips first-party source maps before the runtime stage', () => {
  assert.match(
    DOCKERFILES.api,
    /find \.\/apps \.\/packages[\s\S]*-type d -name node_modules -prune[\s\S]*-path '\*\/dist\/\*' -name '\*\.js\.map' -type f -exec rm -- \{\} \+/,
  );
  const turboBuild = DOCKERFILES.api.indexOf(
    'pnpm exec turbo run build --filter=@offscreen/api',
  );
  const mapStrip = DOCKERFILES.api.indexOf('find ./apps ./packages');
  const runtimeCopy = DOCKERFILES.api.indexOf('COPY --from=build');
  assert.ok(turboBuild >= 0 && mapStrip > turboBuild && runtimeCopy > mapStrip);
});

test('IMG-4 the API image drops the assets of the description page once dependencies are final', () => {
  const dropped = DOCKERFILES.api.indexOf(
    'rm -rf node_modules/.pnpm/swagger-ui-dist@*',
  );
  const installed = DOCKERFILES.api.indexOf('--frozen-lockfile --prod');
  assert.ok(dropped > installed && installed > 0);
  assert.ok(dropped < DOCKERFILES.api.indexOf('AS runtime'));
});

test('IMG-4 IMG-5 the API image has production dependencies only and the migration command', () => {
  assert.match(DOCKERFILES.api, /pnpm install --frozen-lockfile --prod/);
  // The migration Job runs this exact path from /app (see the chart).
  const chartJob = read(
    'infra/kubernetes/charts/storyhand/templates/migration.yaml',
  );
  assert.match(
    chartJob,
    /packages\/foundation\/db\/dist\/src\/migrations\/migrate\.entry\.js/,
  );
  assert.match(chartJob, /workingDir: \/app/);
});

test('IMG-5 the API image holds the history that the migration command is given', () => {
  const chartJob = read(
    'infra/kubernetes/charts/storyhand/templates/migration.yaml',
  );
  const folder = /migrate\.entry\.js, ([^\]]+)\]/.exec(chartJob)?.[1] ?? '';
  assert.ok(existsSync(join(repoRoot, folder, 'meta/_journal.json')), folder);
  const runtime = DOCKERFILES.api.slice(DOCKERFILES.api.indexOf('AS runtime'));
  assert.ok(
    runtime.includes(`\nCOPY --chown=1000:1000 ${folder} ./${folder}\n`),
    `the runtime stage does not copy ${folder}`,
  );
  // The context leaves tools/ out; the folder must be let in again after that.
  const ignore = read('.dockerignore').split('\n');
  assert.ok(ignore.indexOf(`!${folder}`) > ignore.indexOf('tools'), folder);
});

test('IMG-5 the API image keeps the command that the billing repair runs', () => {
  // The CronJob runs the `reconcile` command of Billing's manifest from /app (WL-22).
  const { scripts } = z
    .object({ scripts: z.object({ reconcile: z.string() }) })
    .parse(JSON.parse(read('packages/commerce/billing/package.json')));
  const command = scripts.reconcile.replace('node ', '');
  const chartJob = read(
    'infra/kubernetes/charts/storyhand/templates/billing-repair.yaml',
  );
  assert.ok(chartJob.includes(`packages/commerce/billing/${command}`));
  assert.match(chartJob, /workingDir: \/app/);
});

test('IMG-5 the API image keeps the command that clears expired sign-ins', () => {
  // The CronJob runs the `clear-expired` command of authn's manifest from /app (WL-38).
  const { scripts } = z
    .object({ scripts: z.object({ 'clear-expired': z.string() }) })
    .parse(JSON.parse(read('packages/platform/authn/package.json')));
  const command = scripts['clear-expired'].replace('node ', '');
  const chartJob = read(
    'infra/kubernetes/charts/storyhand/templates/expired-sign-ins.yaml',
  );
  assert.ok(chartJob.includes(`packages/platform/authn/${command}`));
  assert.match(chartJob, /workingDir: \/app/);
});

test('IMG-5 the Worker image keeps the commands that its chores run', () => {
  // The CronJobs run these commands of the Worker's manifest from /app (WL-50, WL-51, WL-65).
  const { scripts } = z
    .object({ scripts: z.record(z.string(), z.string()) })
    .parse(JSON.parse(read('apps/worker/package.json')));
  const chartJobs = read(
    'infra/kubernetes/charts/storyhand/templates/chores.yaml',
  );
  assert.match(chartJobs, /workingDir: \/app/);
  for (const name of ['reconcile-costs', 'clear-pictures', 'erase-accounts']) {
    assert.equal(scripts[name], `node dist/${name}.entry.js`);
    assert.ok(chartJobs.includes(`"name" "${name}"`), name);
  }
  assert.ok(chartJobs.includes('apps/worker/dist/{{ $chore.name }}.entry.js'));
});

test('IMG-6 the Web image is the standalone output with no baked API origin', () => {
  assert.match(DOCKERFILES.web, /\.next\/standalone/);
  assert.match(DOCKERFILES.web, /\.next\/static/);
  const nextConfig = read('apps/web/next.config.ts');
  assert.match(nextConfig, /output: 'standalone'/);
  assert.match(nextConfig, /PHASE_DEVELOPMENT_SERVER/);
});

test('IMG-14 the build context excludes secrets, VCS, build output and non-image trees', () => {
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

test.todo(
  'IMG-4 the API image holds no source or test of the packages it uses',
);

test('IMG-8 a build without its source revision fails', () => {
  for (const [name, text] of Object.entries(DOCKERFILES)) {
    const runtime = text.slice(text.indexOf('AS runtime'));
    assert.ok(
      runtime.includes('RUN : "${BUILD_ID:?BUILD_ID is required}"'),
      name,
    );
  }
});
test('IMG-12 the API image holds the starter content release where the Kind environment names it', () => {
  const runtime = DOCKERFILES.api.slice(DOCKERFILES.api.indexOf('AS runtime'));
  const folder = 'content/starter';
  assert.ok(existsSync(join(repoRoot, folder, 'templates/templates.json')));
  assert.ok(
    runtime.includes(`\nCOPY --chown=1000:1000 ${folder} ./${folder}\n`),
    `the runtime stage does not copy ${folder}`,
  );
  const ignore = read('.dockerignore').split('\n');
  assert.ok(ignore.indexOf(`!${folder}`) > ignore.indexOf('content/*'), folder);
  assert.ok(ignore.includes('content/*'));
  assert.match(
    read('infra/kubernetes/environments/kind.yaml'),
    new RegExp(`^starterContentDir: /app/${folder}$`, 'm'),
  );
});
test('IMG-12 the API image holds the built-in Storytellers and the command that publishes them', () => {
  const text = DOCKERFILES.api;
  const runtime = text.slice(text.indexOf('AS runtime'));
  const folder = 'content/storyteller';
  assert.ok(existsSync(join(repoRoot, folder, 'profiles')));
  assert.ok(
    runtime.includes(`\nCOPY --chown=1000:1000 ${folder} ./${folder}\n`),
    `the runtime stage does not copy ${folder}`,
  );
  // The command is built with the API, from the pruned workspace, and leaves its source behind.
  assert.match(
    text,
    /^RUN turbo prune @offscreen\/api @offscreen\/storyteller-publish --docker$/m,
  );
  assert.match(
    text,
    /turbo run build --filter=@offscreen\/api --filter=@offscreen\/storyteller-publish$/m,
  );
  assert.match(text, /rm -rf [^\n]* tools\/storyteller-publish\/src$/m);
  assert.match(text, /^RUN find \.\/apps \.\/packages \.\/tools \\$/m);
  // The chart runs the program that the tool's manifest names.
  const { bin } = z
    .object({ bin: z.object({ 'storyteller-publish': z.string() }) })
    .parse(JSON.parse(read('tools/storyteller-publish/package.json')));
  const program = bin['storyteller-publish'].replace('./', '');
  assert.ok(
    read(
      'infra/kubernetes/charts/storyhand/templates/storyteller-publication.yaml',
    ).includes(`tools/storyteller-publish/${program}`),
  );
});

test('IMG-12 the build context lets in the Storytellers and their command, without what a developer built', () => {
  const ignore = read('.dockerignore').split('\n');
  const after = (entry: string, earlier: string) => {
    assert.ok(
      ignore.indexOf(entry) > ignore.indexOf(earlier) &&
        ignore.includes(earlier),
      `${entry} after ${earlier}`,
    );
  };
  after('!content/storyteller', 'content/*');
  after('!tools/storyteller-publish', 'tools');
  // A later line wins, so what the folder must not bring is left out again after it.
  for (const kept of ['node_modules', 'dist', '.turbo', 'coverage', 'test']) {
    after(`tools/storyteller-publish/${kept}`, '!tools/storyteller-publish');
  }
});
test.todo(
  'IMG-14 the build context has no environment file or key in any folder',
);

test('IMG-8 every image carries its source revision', () => {
  for (const [name, text] of Object.entries(DOCKERFILES)) {
    assert.match(
      text,
      /^LABEL org\.opencontainers\.image\.revision=\$BUILD_ID$/m,
      name,
    );
  }
});
