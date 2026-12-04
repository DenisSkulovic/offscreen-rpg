import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  REPO_ROOT,
  buildVerificationCatalog,
  buildVerificationPlan,
  discoverWorkspacePackages,
  resolveSubject,
  resolveWorkspaceName,
} from './catalog.mjs';

test('discoverWorkspacePackages reads direct child manifest names', () => {
  const repoRoot = mkdtempSync(join(tmpdir(), 'verify-catalog-'));
  mkdirSync(join(repoRoot, 'packages', 'db'), { recursive: true });
  mkdirSync(join(repoRoot, 'packages', 'cache'), { recursive: true });
  writeFileSync(
    join(repoRoot, 'packages', 'db', 'package.json'),
    JSON.stringify({ name: '@offscreen/cache' }),
  );
  writeFileSync(
    join(repoRoot, 'packages', 'cache', 'package.json'),
    JSON.stringify({ name: '@offscreen/cache' }),
  );

  const packages = discoverWorkspacePackages(repoRoot, 'packages');
  assert.deepEqual(
    packages.map((row) => row.manifestName),
    ['@offscreen/cache', '@offscreen/cache'],
  );
});

test('buildVerificationCatalog registers infra only; discovered packages are not-implemented', () => {
  const catalog = buildVerificationCatalog(REPO_ROOT);
  assert.equal(catalog.infra.implementationStatus, 'registered');
  assert.equal(catalog.infra.adapter, 'suites/infra');
  assert.ok(
    catalog.packages.every(
      (row) => row.implementationStatus === 'not-implemented',
    ),
  );
  assert.ok(catalog.unimplemented.apps.length > 0);
});

test('a direct-child cache manifest resolves as not-implemented with no profile or adapter', () => {
  const repoRoot = mkdtempSync(join(tmpdir(), 'verify-catalog-cache-'));
  mkdirSync(join(repoRoot, 'packages', 'cache'), { recursive: true });
  writeFileSync(
    join(repoRoot, 'packages', 'cache', 'package.json'),
    JSON.stringify({ name: '@offscreen/cache' }),
  );
  const resolved = resolveSubject('package', '@offscreen/cache', repoRoot);
  assert.equal(resolved.ok, true);
  assert.equal(resolved.subject.implementationStatus, 'not-implemented');
  assert.equal('defaultProfile' in resolved.subject, false);
  assert.equal('adapter' in resolved.subject, false);
  const plan = buildVerificationPlan({
    subject: resolved.subject,
    profile: 'standard',
  });
  assert.equal(plan.ok, false);
  assert.match(plan.message, /suite not implemented|missing profile/);
});

test('resolveWorkspaceName rejects ambiguity when two manifests collide', () => {
  const discovered = [
    { dirName: 'db', manifestName: '@offscreen/cache' },
    { dirName: 'db2', manifestName: 'db' },
  ];
  const resolved = resolveWorkspaceName(discovered, 'db');
  assert.equal(resolved.ok, false);
  assert.match(resolved.message, /ambiguous/);
});

test('buildVerificationPlan rejects an unknown infra profile', () => {
  const plan = buildVerificationPlan({
    subject: buildVerificationCatalog(REPO_ROOT).infra,
    profile: 'bogus',
  });
  assert.equal(plan.ok, false);
  assert.match(plan.message, /unknown profile/);
});

test('infra lifecycle profile keeps section order and marks live sections NOT-RUN without --live', () => {
  const plan = buildVerificationPlan({
    subject: buildVerificationCatalog(REPO_ROOT).infra,
    profile: 'lifecycle',
    live: false,
  });
  assert.equal(plan.ok, true);
  assert.deepEqual(
    plan.plan.sections.map((row) => row.id),
    ['dev-lifecycle', 'dev-recovery', 'dev-selective-profiles'],
  );
  assert.ok(plan.plan.sections.every((row) => row.plannedStatus === 'NOT-RUN'));
  assert.equal(plan.plan.incomplete, true);
});
