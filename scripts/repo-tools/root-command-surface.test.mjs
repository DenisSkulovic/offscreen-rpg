import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');

function readJson(relativePath) {
  return JSON.parse(readFileSync(join(repoRoot, relativePath), 'utf8'));
}

const rootPkg = readJson('package.json');

const REQUIRED_ROOT_KEYS = [
  'dev',
  'dev:setup',
  'dev:db',
  'dev:service',
  'dev:migrate',
  'dev:stop',
  'build',
  'typecheck',
  'lint',
  'lint:deps',
  'repo:brief',
  'wiki:find',
  'wiki:read',
  'wiki:health',
  'stack:preflight',
  'stack:status',
  'stack:down',
  'infra:status',
  'infra:repair',
  'repo:commit:check',
];

const FORBIDDEN_ROOT_KEYS = [
  'infra:plan',
  'infra:up',
  'test:fast',
  'repo:affected',
  'dev:host',
  'infra',
  'infra:down',
  'story:local',
  'story:server',
  'chamber',
  'chamber:packet',
  'chamber:scenario',
  'dev:new',
  'dev:reserve',
  'dev:attach',
  'stack:up',
  'stack:reset',
  'story:play',
  'story:inspect',
  'test:stories',
  'test:longform',
  'admin:bootstrap-staff',
  'test:focus',
  'db:baseline',
  'db:reset:test',
  'repo:module-graph',
  'repo:module-graph:test',
  'repo:host-domain-imports',
  'repo:host-domain-imports:test',
];

test('root package.json exposes the supported public command surface', () => {
  for (const key of REQUIRED_ROOT_KEYS) {
    assert.ok(key in rootPkg.scripts, `missing root script ${key}`);
  }

  assert.equal(rootPkg.scripts.dev, 'bash scripts/dev.sh dev');
  assert.equal(rootPkg.scripts['dev:migrate'], 'bash scripts/dev.sh migrate');
  assert.equal(rootPkg.scripts['dev:setup'], 'bash scripts/dev.sh setup');
  assert.equal(rootPkg.scripts['dev:service'], 'bash scripts/dev.sh service');

  for (const [key, value] of Object.entries(rootPkg.scripts)) {
    assert.equal(typeof value, 'string', `root script ${key} must be a string`);
    assert.ok(value.length > 0, `root script ${key} must be non-empty`);
    assert.doesNotMatch(
      value,
      /turbo run dev/,
      `root script ${key} must not run turbo run dev`,
    );
    assert.doesNotMatch(
      value,
      /compose\.mjs/,
      `root script ${key} must not invoke compose.mjs`,
    );
    assert.doesNotMatch(
      value,
      /infra-cli\.mjs (up|plan)\b/,
      `root script ${key} must not invoke retired infra-cli plan/up`,
    );
  }

  for (const key of FORBIDDEN_ROOT_KEYS) {
    assert.ok(!(key in rootPkg.scripts), `forbidden root script ${key}`);
  }
});

test('retired executable entrypoints stay absent', () => {
  for (const file of [
    'focused-integration.mjs',
    'baseline.mjs',
    'reset-test-db.mjs',
    'longform-acceptance.mjs',
    'admin-bootstrap-staff.mjs',
    'story-play.mjs',
    'story-session-report.mjs',
    'story-session-report.test.mjs',
    'plan-storyteller-saved-repair.mjs',
    'affected-check.mjs',
    'affected-check.test.mjs',
  ]) {
    assert.ok(
      !existsSync(join(repoRoot, 'scripts', 'repo-tools', file)),
      `retired script ${file} must not exist`,
    );
  }
});
