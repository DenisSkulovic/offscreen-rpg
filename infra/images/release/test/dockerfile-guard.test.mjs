import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const appReleaseDir = dirname(dirname(fileURLToPath(import.meta.url)));
const commonDir = join(appReleaseDir, '../common');
const repoRoot = join(appReleaseDir, '../../..');
const NODE_DIGEST =
  'sha256:a9f5f7c91a432850b2a8a7797adf5eadb6c733ceed61167806cee7ea7fbc29df';

function toolchainResolved() {
  const pin = Object.fromEntries(
    readFileSync(join(commonDir, 'toolchain.pin'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => line.split('=', 2)),
  );
  return `${pin.NODE_IMAGE}@${pin.NODE_DIGEST}`;
}

function assertArgPlumbing(text, { targets = [] } = {}) {
  assert.match(text, /^ARG NODE_IMAGE$/m);
  assert.match(text, /^ARG PNPM_VERSION$/m);
  assert.doesNotMatch(text, /^FROM docker\.io\/library\/node/m);
  assert.match(text, /^FROM \$\{NODE_IMAGE\}/m);
  assert.match(text, /corepack prepare pnpm@\$\{PNPM_VERSION\}/);
  for (const target of targets) {
    assert.match(text, new RegExp(`FROM runtime-base AS ${target}`));
  }
}

test('release service Dockerfile keeps API and authority runtime invariants', () => {
  const text = readFileSync(join(appReleaseDir, 'Dockerfile.services'), 'utf8');
  assertArgPlumbing(text, { targets: ['api', 'game-authority', 'worker'] });
  const api = text.slice(text.indexOf('FROM runtime-base AS api'));
  const authority = text.slice(
    text.indexOf('FROM runtime-base AS game-authority'),
    text.indexOf('FROM runtime-base AS worker'),
  );
  for (const section of [api, authority]) {
    assert.doesNotMatch(section, /\bCOPY\b[^\n]*\bcontent\//);
    assert.doesNotMatch(section, /\bARG\b[^\n]*(SECRET|TOKEN|PASSWORD|KEY)/i);
    assert.match(section, /0\.0\.0\.0/);
    assert.match(section, /release-process-env-shim\.mjs/);
    assert.match(section, /USER node/);
  }
});

test('Dockerfile.services worker target pins toolchain args and has no database URL', () => {
  const text = readFileSync(join(appReleaseDir, 'Dockerfile.services'), 'utf8');
  const worker = text.slice(text.indexOf('FROM runtime-base AS worker'));
  assert.match(worker, /CMD \["node", "apps\/worker\/dist\/main\.js"\]/);
  assert.match(worker, /test -f apps\/worker\/dist\/main\.js/);
  assert.match(worker, /test -f apps\/worker\/dist\/roles\/temporal-probe\/workflows\.js/);
  assert.match(worker, /ENV WORKER_HEALTH_HOST=0\.0\.0\.0/);
  assert.match(worker, /ENV WORKER_HEALTH_PORT=3003/);
  assert.match(worker, /EXPOSE 3003/);
  assert.doesNotMatch(worker, /control-main\.js|executor-main\.js|bootstrap\/main\.js/);
  assert.doesNotMatch(worker, /WORKER_ROLE=/);
  assert.doesNotMatch(worker, /\bCOPY\b[^\n]*\bcontent\//);
  assert.doesNotMatch(worker, /\bARG\b[^\n]*(SECRET|TOKEN|PASSWORD|KEY)/i);
  assert.doesNotMatch(worker, /DATABASE_URL|POSTGRES_URL|PGPASSWORD/);
  assert.doesNotMatch(worker, /OPENAI|ANTHROPIC|API_KEY|PROVIDER/);
  assert.match(worker, /test ! -e content/);
  assert.match(worker, /USER node/);
});

test('toolchain.pin matches builders and recipes consume ARG plumbing', () => {
  const resolved = toolchainResolved();
  assert.match(resolved, new RegExp(NODE_DIGEST.replace('.', '\\.')));
  for (const name of ['Dockerfile.services', 'Dockerfile.web']) {
    const dockerfile = readFileSync(join(appReleaseDir, name), 'utf8');
    assertArgPlumbing(dockerfile);
  }
  const dev = readFileSync(join(repoRoot, 'infra/images/development/Dockerfile'), 'utf8');
  assertArgPlumbing(dev);
  const lib = readFileSync(join(appReleaseDir, 'lib-build.sh'), 'utf8');
  assert.match(lib, /--build-arg "NODE_IMAGE=\$\{TOOLCHAIN_NODE_IMAGE\}"/);
  assert.match(lib, /--build-arg "PNPM_VERSION=\$\{PNPM_VERSION\}"/);
  assert.match(lib, /--target "\$image"/);
});

test('Dockerfile.web is a portable release-edge artifact with no baked API target', () => {
  const text = readFileSync(join(appReleaseDir, 'Dockerfile.web'), 'utf8');
  assertArgPlumbing(text);
  assert.doesNotMatch(text, /\bCOPY\b[^\n]*\bcontent\//);
  assert.doesNotMatch(text, /\bARG\b[^\n]*(SECRET|TOKEN|PASSWORD|KEY)/i);

  // Direct Next build under the release-edge profile, never the cached turbo task.
  assert.match(
    text,
    /^RUN OFFSCREEN_WEB_PROFILE=release-edge pnpm --filter @offscreen\/web exec next build$/m,
  );
  assert.doesNotMatch(text, /turbo run build[^\n]*@offscreen\/web(?!\^)/);
  // Artifact verifier runs after the build and names the release-edge profile.
  const build = text.indexOf('exec next build');
  const verify = text.indexOf(
    'node infra/images/release/verify-production-rewrite.mjs apps/web/.next release-edge',
  );
  assert.ok(build > 0 && verify > build, 'verifier step follows next build');
  assert.match(text, /COPY infra\/images\/release\/verify-production-rewrite\.mjs/);
  assert.doesNotMatch(text, /release-service-origin|LAB_NEST_SERVICE_ORIGIN/);

  // No API origin or namespace baked at build or in the runner; deployment supplies them.
  assert.doesNotMatch(text, /API_PROXY_ORIGIN|API_INTERNAL_ORIGIN|OFFSCREEN_LAB_NEST_ORIGIN/);
  assert.doesNotMatch(text, /svc\.cluster\.local|lab-edge/);
  assert.doesNotMatch(text, /^\s*(?:ENV|ARG)\s+OFFSCREEN_WEB_API_NAMESPACE/m);
  assert.doesNotMatch(text, /^\s*ENV\s+OFFSCREEN_WEB_PROFILE/m);

  const runner = text.slice(text.indexOf('FROM base AS runner'));
  assert.match(runner, /HOSTNAME=0\.0\.0\.0/);
  assert.doesNotMatch(runner, /127\.0\.0\.1|localhost/i);
  assert.match(runner, /USER nextjs/);
  assert.match(runner, /\.next\/standalone/);
  assert.match(runner, /\.next\/static/);
  assert.match(runner, /apps\/web\/public/);
  assert.match(runner, /CMD \["node", "server\.js"\]/);

  assert.equal(
    existsSync(join(appReleaseDir, 'release-service-origin.mjs')),
    false,
    'retired origin module stays removed',
  );
  const lib = readFileSync(join(appReleaseDir, 'lib-build.sh'), 'utf8');
  assert.doesNotMatch(lib, /release-service-origin/);

  const webPkg = readFileSync(
    join(repoRoot, 'apps/web/package.json'),
    'utf8',
  );
  assert.match(webPkg, /"dev":\s*"[^"]*127\.0\.0\.1/);
  assert.match(webPkg, /"start":\s*"[^"]*127\.0\.0\.1/);
});
test('release artifact is rejected by the local profile and local output is never promoted', async () => {
  const { assertLocalCompatArtifact, assertReleaseArtifact } = await import(
    '../verify-production-rewrite.mjs'
  );
  const marker = (profile) => ({
    config: { env: { OFFSCREEN_WEB_ARTIFACT_PROFILE: profile } },
  });
  const release = {
    routesManifest: { rewrites: { beforeFiles: [], afterFiles: [], fallback: [] } },
    requiredServerFiles: marker('release-edge'),
  };
  assert.doesNotThrow(() => assertReleaseArtifact(release));
  assert.throws(() => assertLocalCompatArtifact(release), /local-compat/);
  const local = {
    routesManifest: {
      rewrites: {
        beforeFiles: [],
        afterFiles: [{ source: '/api/health', destination: 'http://127.0.0.1:3001/api/health' }],
        fallback: [],
      },
    },
    requiredServerFiles: marker('local-compat'),
  };
  assert.throws(() => assertReleaseArtifact(local), /release-edge/);
});
