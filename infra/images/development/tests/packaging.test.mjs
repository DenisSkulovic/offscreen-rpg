import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  DEV_IMAGE_RUNTIME_MODULES,
  devImagePackagingFingerprint,
  missingDevImageRuntimeModules,
} from '../packaging.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '../../../..');

test('the dev image packages every runtime module the workloads invoke', () => {
  assert.deepEqual(missingDevImageRuntimeModules(repo), []);
  const dockerfile = readFileSync(
    join(repo, 'infra/images/development/Dockerfile'),
    'utf8',
  );
  assert.match(
    dockerfile,
    /tools\/dev-environments\/runtime\/check-packaging\.mjs --check/,
  );
  assert.doesNotMatch(dockerfile, /infra\/dev\//);
  assert.doesNotMatch(dockerfile, /dev-pod-(compile-watch|web-receipt)/);
  assert.match(dockerfile, /COPY tools \.\/tools/);
  const fingerprint = devImagePackagingFingerprint(repo);
  assert.equal(fingerprint, devImagePackagingFingerprint(repo));
  assert.equal(fingerprint.length, 64);
});

test('missing runtime source fails the image check', () => {
  const empty = mkdtempSync(join(tmpdir(), 'dev-image-'));
  const missing = missingDevImageRuntimeModules(empty);
  assert.ok(
    missing.includes('tools/dev-environments/runtime/compile-watch.mjs'),
  );
  assert.ok(missing.includes('tools/dev-environments/runtime/generation.mjs'));
});

test('agent stages are distinct targets and the default target stays the legacy runner', () => {
  const dockerfile = readFileSync(
    join(repo, 'infra/images/development/Dockerfile'),
    'utf8',
  );
  const stages = [...dockerfile.matchAll(/^FROM \S+ AS (\S+)/gm)].map((m) => m[1]);
  assert.deepEqual(stages, ['base', 'installed', 'deps', 'agent-build', 'agent-runtime', 'api-foundation-build', 'api-foundation-runtime', 'runner']);
  const section = (name) =>
    dockerfile.split(/^FROM /m).find((block) => block.includes(` AS ${name}\n`)) ?? '';
  const deps = section('deps');
  for (const f of ['web', 'api', 'game-authority', 'worker']) {
    assert.match(deps, new RegExp(`--filter=@offscreen/${f}\\^\\.\\.\\.`));
  }
  assert.doesNotMatch(deps, /agent-worker/);
  assert.doesNotMatch(section('runner'), /agent/);
  assert.match(section('runner'), /check-packaging\.mjs --check/);
  const build = section('agent-build');
  assert.match(build, /AGENT_ROLE_FILTER="@offscreen\/agent-worker\.\.\."/);
  assert.match(build, /turbo run build --filter="\$\{AGENT_ROLE_FILTER\}"/);
  const runtime = section('agent-runtime');
  assert.match(runtime, /USER node/);
  assert.match(runtime, /CMD \["node", "\/app\/apps\/agent-worker\/dist\/main\.js"\]/);
  assert.doesNotMatch(runtime, /check-packaging|watch|compile-watch/);
});
